#!/usr/bin/env bash
# captura-pantalla.sh <monitor|region> <carpeta>
modo=${1:?falta el modo: monitor o region}
carpeta=${2:?falta la carpeta de destino}
pedir=$HOME/.config/hypr/scripts/pedir-ags.sh

case "$modo" in
    monitor) argumentos=(-m output -m active) ;;
    region) argumentos=(-m region) ;;
    *)
        printf 'captura-pantalla: modo desconocido: %s (monitor o region)\n' "$modo" >&2
        exit 2
        ;;
esac

# shellcheck source=lib/avisos-pantalla.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/lib/avisos-pantalla.sh" || exit 1

mkdir -p -- "$carpeta" || exit 1
carpeta=$(cd -- "$carpeta" && pwd) || exit 1
temporal=$(mktemp -d -- "${carpeta%/}/.captura.XXXXXXXX") || exit 1
nombre="$(date +%Y-%m-%d-%H%M%S)_${temporal##*.}_hyprshot.png"
ruta="${carpeta%/}/$nombre"
ocultos=false

mostrar_popups() {
    if [[ "$ocultos" == true ]]; then
        "$pedir" mostrar-popups-captura >/dev/null 9>&-
        ocultos=false
    fi
}

limpiar() {
    mostrar_popups
    rm -rf -- "${temporal:?}"
}
trap limpiar EXIT

if [[ "$modo" == monitor ]]; then
    estado="${XDG_RUNTIME_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}}/gigishell"
    mkdir -p -- "$estado" || exit 1
    exec 9>"$estado/captura-pantalla.lock" || exit 1
    flock -x 9 || exit 1
    if "$pedir" ocultar-popups-captura >/dev/null 9>&-; then
        ocultos=true
        # Dejar que GTK retire la capa antes de capturar.
        sleep 0.1
    fi
fi

hyprshot -s "${argumentos[@]}" -o "$temporal" -f "$nombre" 9>&-
mostrar_popups
exec 9>&-

# hyprshot puede devolver 1 aun habiendo guardado la imagen.
[[ -s "$temporal/$nombre" ]] || exit 0
mv -T -- "$temporal/$nombre" "$ruta" || exit 1
avisar_archivo_pantalla captura.guardada "Captura guardada" "$ruta" -i "$ruta"
