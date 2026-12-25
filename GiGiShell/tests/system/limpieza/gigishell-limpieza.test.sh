#!/usr/bin/env bash
# gigishell-limpieza (root, sin contraseña): que borre solo lo que se regenera.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/limpieza
utilidades awk du find rm grep touch mkdir
CACHE=$T/cache BD=$T/bd TMPD=$T/vartmp
copiar gigishell-limpieza.sh '/var/cache/pacman/pkg' "$CACHE" '/var/lib/pacman' "$BD" '/var/tmp' "$TMPD"
correr() { limpiar_registro; SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }
restos() { ls -A "$1" | LC_ALL=C sort | xargs; }
utilidades ls sort xargs

# ── Caché de pacman ──
mkdir -p "$CACHE" "$BD/local/uno" "$BD/local/dos"
printf '%%NAME%%\nlib-uno\n\n%%VERSION%%\n1:2.0-1\n\n%%ARCH%%\nx86_64_v3\n' > "$BD/local/uno/desc"
printf '%%NAME%%\ndos\n\n%%VERSION%%\n3-1\n\n%%ARCH%%\nany\n' > "$BD/local/dos/desc"
conservar='dos-3-1-any.pkg.tar.zst lib-uno-1:2.0-1-x86_64_v3.pkg.tar.zst lib-uno-1:2.0-1-x86_64_v3.pkg.tar.zst.sig'
for f in $conservar lib-uno-1:1.0-1-x86_64_v3.pkg.tar.zst lib-uno-1:2.0-1-x86_64.pkg.tar.zst \
    quitado-1-1-any.pkg.tar.xz quitado-1-1-any.pkg.tar.xz.sig notas.txt; do echo x > "$CACHE/$f"; done
mkdir "$CACHE/download-viejo" "$CACHE/download-enmarcha"; touch -d '2 hours ago' "$CACHE/download-viejo"
: > "$BD/db.lck"
correr paccache
igual "pacman trabajando: no toca nada" "1 10" "$rc $(ls "$CACHE" | grep -c .)"
rm "$BD/db.lck"
correr paccache
igual "paccache" 0 "$rc"
igual "quedan la versión y arquitectura instaladas y lo que no es un paquete" \
    "dos-3-1-any.pkg.tar.zst download-enmarcha ${conservar#* } notas.txt" "$(restos "$CACHE")"
contiene "informa de lo liberado" '^[0-9]+$' "$SALIDA"
mv_bd=$BD/local; rm -rf "${mv_bd:?}"; echo x > "$CACHE/otro-1-1-any.pkg.tar.zst"
correr paccache
igual "sin base local legible: no vacía la caché" "1 si" "$rc $([[ -e $CACHE/dos-3-1-any.pkg.tar.zst ]] && echo si || echo no)"

# ── /var/tmp ──
mkdir -p "$TMPD"/{antiguo,conreciente,systemd-private-abc-x.service-1/tmp}
echo x > "$TMPD/antiguo/f"; echo x > "$TMPD/suelto"; echo x > "$TMPD/conreciente/nuevo"; echo x > "$TMPD/hoy"
touch -d '10 days ago' "$TMPD"/antiguo/f "$TMPD/antiguo" "$TMPD/suelto" "$TMPD/conreciente" \
    "$TMPD"/systemd-private-*/tmp "$TMPD"/systemd-private-*
correr tmp
igual "una carpeta vieja con algo reciente no es un fallo" 0 "$rc"
igual "borra lo viejo y deja lo reciente" "no no si si" \
    "$(for f in suelto antiguo/f conreciente/nuevo hoy; do [[ -e $TMPD/$f ]] && echo si || echo no; done | xargs)"
[[ -d $(echo "$TMPD"/systemd-private-*/tmp) ]] || fallo "el /var/tmp privado de un servicio vivo no se toca"

# ── journal: el argumento llega de un JSON a una orden de root ──
anotar journalctl
for malo in '200M; rm -rf /' '-1G' '10' 'M' '1T'; do
    correr journal "$malo"
    igual "tamaño rechazado: $malo" "2 " "$rc $(registro)"
done
correr journal 50M
contiene "tamaño válido" '^journalctl --vacuum-size=50M$' "$(registro)"

# ── huérfanos ──
pacman_dice() {   # código de -Qtdq, salida, código de -Qq
    falso pacman "echo \"pacman \$*\" >> '$REG'
case \$1 in -Qtdq) printf '%s' '$2'; exit $1 ;; -Qq) exit ${3:-0} ;; -Qi) printf 'Installed Size  : 2.00 KiB\nInstalled Size  : 1.00 MiB\n' ;; esac"
}
pacman_dice 1 ''; correr huerfanos
igual "sin huérfanos" "0 0" "$rc $SALIDA"
no_contiene "y sin llamar a -Rns" 'Rns' "$(registro)"
pacman_dice 1 '' 1; correr huerfanos
igual "base de datos ilegible: error" 1 "$rc"
pacman_dice 0 $'a\nb'; correr huerfanos
igual "suma lo liberado" "0 1050624" "$rc $SALIDA"
contiene "quita los que pacman eligió" '^pacman -Rns --noconfirm -- a b$' "$(registro)"

correr rm /etc
igual "verbo desconocido" 2 "$rc"
fin
