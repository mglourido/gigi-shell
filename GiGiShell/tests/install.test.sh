#!/usr/bin/env bash
# install.sh: las funciones que borran, escriben en /etc o deciden por hardware. Se extraen del
# instalador y se ejecutan sueltas; el instalador entero no se lanza nunca desde aquí.
source "$(dirname "$(readlink -f "$0")")/hypr/scripts/_aislado.sh"
RAIZ=$(readlink -f "$(dirname "$0")/..")
utilidades cat sed id mktemp rm rmdir mkdir chmod xargs grep
FUNCIONES=$T/funciones.sh
# funcion NOMBRE… → añade a $FUNCIONES la definición tal cual está en install.sh.
funcion() {
    local n def
    for n in "$@"; do
        def=$(sed -n "/^$n() *{.*}\$/p; /^$n() *{ *\(#.*\)\{0,1\}\$/,/^}/p" "$RAIZ/install.sh")
        [[ -n "$def" ]] || { echo "FALLO: install.sh ya no define $n"; exit 1; }
        printf '%s\n' "$def" >> "$FUNCIONES"
    done
}
funcion info warn die reservar_backup preguntar_si_no preguntar_eleccion elegir_perfil \
    tiene_bateria detectar_perfil_gpu caches_paquetes anotar_caches limpiar_temporales \
    instalar_sudoers paquetes_instalar
sed -i -e "s|/sys/class/power_supply|$T/energia|g" -e "s|/sys/bus/pci/devices|$T/pci|g" "$FUNCIONES"
# guion CUERPO → lo ejecuta con las funciones cargadas y las mismas opciones que el instalador.
guion() {
    limpiar_registro
    printf 'set -euo pipefail\nDEGRADED=() PAQUETES_FALLIDOS=()\nsource %q\n%s\n' "$FUNCIONES" "$1" > "$T/guion.sh"
    SALIDA=$(aislado "$BASH_REAL" "$T/guion.sh" 2>&1); rc=$?
}

# ── Copias de seguridad ──
mkdir -p "$T/copia"; echo previa > "$T/copia/dato"
guion "BACKUP_BASE='$T/copia' BACKUP_RESERVADO=0; reservar_backup; echo \"\$BACKUP\"; reservar_backup; echo \"\$BACKUP\""
igual "una carpeta que ya existe no se reutiliza, y la reservada sí" "$T/copia-1 $T/copia-1" "$(xargs <<< "$SALIDA")"

# ── Temporales: solo lo que creó esta instalación ──
montar_caches() {
    rm -rf "${CASA:?}/.cache" "${CASA:?}/go"
    mkdir -p "$CASA/.cache/yay/mio" "$CASA/.cache/gigishell/cargo"
}
limpieza() {   # RUST_FALLO
    montar_caches
    guion "declare -A CACHES_PREVIAS=(); CACHES_ANOTADAS=0 RUST_FALLO=$1
anotar_caches; mkdir -p \"\$HOME/.cache/yay/nuevo\" \"\$HOME/go/pkg/mod\"; chmod a-w \"\$HOME/go/pkg/mod\"
limpiar_temporales"
}
quedan() { for d in .cache/yay/mio .cache/yay/nuevo .cache/gigishell/cargo go; do [[ -e $CASA/$d ]] && echo -n "si " || echo -n "no "; done; }
limpieza 0
igual "conserva la caché previa y borra la nueva" "si no no no " "$(quedan)"
limpieza 1
igual "con un binario sin compilar, la caché de cargo se queda" "si no si no " "$(quedan)"
montar_caches
guion 'declare -A CACHES_PREVIAS=(); CACHES_ANOTADAS=0 RUST_FALLO=0; limpiar_temporales'
[[ -d $CASA/.cache/yay/mio ]] || fallo "sin haber anotado las cachés no se borra ninguna de paquetes"

# ── sudoers: nunca se instala sin validar ──
printf '__GIGISHELL_USER__ ALL=(root) NOPASSWD: X\n' > "$T/plantilla"
falso sudo '"$@"'
falso install "echo \"install \$*\" >> '$REG'; cat \"\${@: -2:1}\" >> '$REG'"
falso visudo 'exit 1'
guion "instalar_sudoers '$T/plantilla' /destino aviso || echo rechazada"
contiene "no valida: avisa" 'rechazada' "$SALIDA"
no_contiene "y no la instala" '^install' "$(registro)"
falso visudo 'exit 0'
guion "instalar_sudoers '$T/plantilla' /destino aviso"
contiene "válida: con modo 440" '^install -Dm440 .* /destino$' "$(registro)"
contiene "con el usuario real" "^$(id -un) ALL" "$(registro)"

# ── Paquetes ──
ayudante() {   # código de -Syu; el paquete `malo` falla siempre
    falso yay "echo \"yay \$*\" >> '$REG'; [[ \$1 == -Syu ]] && exit $1; [[ \${!#} != malo ]]"
}
falso pacman '[[ $2 == puesto ]]'
instalar='AYUDANTE_AUR=yay INTERACTIVE=0; run_interactive() { "$@"; }
paquetes_instalar puesto bueno malo; echo "fallidos=${PAQUETES_FALLIDOS[*]}"'
ayudante 0; guion "ASSUME_YES=0; $instalar"
igual "todo junto, y sin --noconfirm si no se dio permiso" "yay -Syu --needed puesto bueno malo" "$(registro)"
ayudante 1; guion "ASSUME_YES=0; $instalar"
igual "rechazado o fallido sin permiso: se detiene sin reintentar" "1 1" "$rc $(grep -c yay "$REG")"
guion "ASSUME_YES=1; $instalar"
contiene "con permiso, reintenta uno a uno y anota el culpable" '^fallidos=malo$' "$SALIDA"
no_contiene "sin reinstalar lo que ya está" ' puesto$' "$(grep -- ' -S ' "$REG")"

# ── Perfil de GPU ──
equipo() {   # con_batería vendor…
    rm -rf "${T:?}/pci" "${T:?}/energia"; mkdir -p "$T/pci" "$T/energia/AC"
    echo Mains > "$T/energia/AC/type"
    if (( $1 )); then mkdir "$T/energia/BAT0"; echo Battery > "$T/energia/BAT0/type"; fi
    shift
    local i=0 v
    for v in "$@"; do
        i=$((i + 1)); mkdir "$T/pci/$i"; echo 0x030000 > "$T/pci/$i/class"; echo "$v" > "$T/pci/$i/vendor"
    done
}
perfil() { equipo "$@"; guion 'detectar_perfil_gpu || echo ninguno'; echo "$SALIDA"; }
igual "portátil híbrido" laptop-hibrida "$(perfil 1 0x8086 0x10de)"
igual "sobremesa con iGPU y NVIDIA" sobremesa-nvidia "$(perfil 0 0x8086 0x10de)"
igual "sobremesa AMD" sobremesa-amd "$(perfil 0 0x1002)"
igual "portátil AMD" integrada "$(perfil 1 0x1002)"
igual "Intel" integrada "$(perfil 0 0x8086)"
igual "sin GPU reconocida" ninguno "$(perfil 0 0x1234)"
for p in laptop-hibrida sobremesa-nvidia sobremesa-amd integrada; do
    [[ -f $RAIZ/hypr/gigishell/gpu/$p.lua ]] || fallo "perfil detectable sin módulo: $p"
done

# ── Actualizar no pregunta ──
guion 'INTERACTIVE=1 ACTUALIZAR=1; preguntar_eleccion x no || echo no; preguntar_eleccion x si && echo si
elegir_perfil Kitty laptop; elegir_perfil Kitty ""'
igual "vale lo predeterminado y se conserva el perfil" "no si conservar auto" "$(xargs <<< "$SALIDA")"
fin
