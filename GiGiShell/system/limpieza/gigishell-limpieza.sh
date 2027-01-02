#!/usr/bin/env bash
# Operaciones de limpieza root-owned; solo deben borrar datos regenerables y no aceptar rutas arbitrarias.
# Diseño, verbos autorizados y efectos: docs/hyprland-modulos/almacenamiento/README.md.
set -uo pipefail

export LC_ALL=C

# Lo que ocupa una ruta en disco (bloques ASIGNADOS, no tamaño aparente), o 0. Se usa para poder
# informar de cuánto se ha liberado de verdad en vez de fiarse de lo que diga cada herramienta
# (journalctl no imprime nada útil). Asignados y no `du -b` porque es como mide la estimación
# (`gigishell-almacenamiento`) y porque el journal son ficheros dispersos: con `-b` daba el doble.
_tam() {
    local total=0 r
    for r in "$@"; do
        [[ -e "$r" ]] || continue
        total=$((total + $(du -sx --block-size=1 -- "$r" 2>/dev/null | awk 'END{print $1+0}')))
    done
    echo "$total"
}

case "${1:-}" in
    # ── Sondas de solo lectura ───────────────────────────────────────────────
    # snapper puede responder «Sin permisos» con rc=0; consulta btrfs antes de informar cero.
    instantaneas)
        if command -v snapper >/dev/null 2>&1; then
            n=$(snapper --machine-readable csv list 2>/dev/null | awk 'NR > 1 && length($0) > 0 { n++ } END { print n+0 }' || true)
            [[ "$n" =~ ^[0-9]+$ ]] && { echo "$n"; exit 0; }
        fi
        if command -v btrfs >/dev/null 2>&1; then
            n=$(btrfs subvolume list -s / 2>/dev/null | grep -c . || true)
            [[ "$n" =~ ^[0-9]+$ ]] && { echo "$n"; exit 0; }
        fi
        echo 0
        ;;

    # ── Limpiezas ────────────────────────────────────────────────────────────
    # Conserva la versión y arquitectura instaladas para permitir reinstalar sin red.
    # No uses paccache: CachyOS puede cambiar la cadena de arquitectura de una versión a otra.
    # No borres mientras pacman tenga db.lck.
    paccache)
        cache=/var/cache/pacman/pkg
        [[ -e /var/lib/pacman/db.lck ]] && { echo "pacman está en uso (existe db.lck); se reintentará en la próxima limpieza" >&2; exit 1; }
        antes=$(_tam "$cache")
        # Lee nombre, versión y arquitectura de la base local, no de salida traducida.
        declare -A instalada=()
        while IFS=$'\t' read -r n v a; do
            [[ -n "$n" ]] && instalada[$n]="$v $a"
        done < <(awk '/^%NAME%$/{getline; n=$0} /^%VERSION%$/{getline; v=$0} /^%ARCH%$/{getline; a=$0}
                      ENDFILE{ if (n != "") print n "\t" v "\t" a; n = v = a = "" }' /var/lib/pacman/local/*/desc)
        # Si la base local no se pudo leer, no borres la caché.
        ((${#instalada[@]} > 0)) || { echo "no se pudo leer la base de datos local de pacman" >&2; exit 1; }
        sobran=()
        for ruta in "$cache"/*.pkg.tar*; do
            [[ -f "$ruta" ]] || continue
            f=${ruta##*/}
            base=${f%%.pkg.tar*}
            [[ "$base" =~ ^(.+)-([^-]+-[^-]+)-([^-]+)$ ]] || continue
            [[ "${instalada[${BASH_REMATCH[1]}]:-}" == "${BASH_REMATCH[2]} ${BASH_REMATCH[3]}" ]] || sobran+=("$ruta")
        done
        ((${#sobran[@]})) && rm -f -- "${sobran[@]}"
        # Retira descargas parciales de más de una hora.
        find "$cache" -mindepth 1 -maxdepth 1 -type d -name 'download-*' -mmin +60 \
            -exec rm -rf -- {} + 2>/dev/null
        despues=$(_tam "$cache")
        echo $((antes - despues))
        ;;

    # Valida el tamaño antes de pasarlo a journalctl desde un proceso root.
    journal)
        retener=${2:-200M}
        [[ "$retener" =~ ^[0-9]+[KMG]$ ]] || { echo "tamaño inválido: $retener" >&2; exit 2; }
        command -v journalctl >/dev/null 2>&1 || { echo "falta journalctl" >&2; exit 1; }
        antes=$(_tam /var/log/journal)
        journalctl --vacuum-size="$retener" >/dev/null 2>&1 || { echo "journalctl --vacuum-size falló" >&2; exit 1; }
        despues=$(_tam /var/log/journal)
        echo $((antes - despues))
        ;;

    # Limpia /var/tmp antiguo; /tmp es un tmpfs con ficheros activos y no se toca.
    tmp)
        antes=$(_tam /var/tmp)
        # Excluye temporales privados de servicios y solo elimina directorios vacíos.
        find /var/tmp -xdev -mindepth 1 -mtime +1 ! -path '/var/tmp/systemd-private-*' \
            \( ! -type d -o -empty \) -delete 2>/dev/null || { echo "find /var/tmp falló" >&2; exit 1; }
        despues=$(_tam /var/tmp)
        echo $((antes - despues))
        ;;

    # Pacman determina los huérfanos; no invoques -Rns con una lista vacía.
    huerfanos)
        command -v pacman >/dev/null 2>&1 || { echo "falta pacman" >&2; exit 1; }
        salida=$(pacman -Qtdq 2>/dev/null)
        rc=$?
        if ((rc != 0)); then
            # rc=1 puede significar lista vacía; confirma que la base local responde.
            if ((rc == 1)) && [[ -z "$salida" ]] && pacman -Qq >/dev/null 2>&1; then
                rc=0 # Consulta válida sin paquetes huérfanos.
            else
                echo "pacman -Qtdq falló" >&2
                exit 1
            fi
        fi
        if [[ -n "$salida" ]]; then
            mapfile -t orfanos <<< "$salida"
        else
            orfanos=()
        fi
        ((${#orfanos[@]} == 0)) && { echo 0; exit 0; }
        # Mide el tamaño antes de desinstalar los paquetes.
        liberado=$(pacman -Qi -- "${orfanos[@]}" 2>/dev/null | awk -F': *' '
            /^Installed Size/ {
                n = $2 + 0; u = $2; sub(/^[0-9.,]+ */, "", u)
                m = (u ~ /^KiB/) ? 1024 : (u ~ /^MiB/) ? 1048576 : (u ~ /^GiB/) ? 1073741824 : 1
                t += n * m
            } END { printf "%d\n", t }')
        pacman -Rns --noconfirm -- "${orfanos[@]}" >/dev/null 2>&1 || { echo "pacman -Rns falló" >&2; exit 1; }
        echo "$liberado"
        ;;

    *)
        echo "uso: $0 {instantaneas|paccache|journal <tamaño>|tmp|huerfanos}" >&2
        exit 2
        ;;
esac
