#!/usr/bin/env bash
# captura-pantalla.sh <monitor|region> <carpeta> — captura de pantalla y su aviso.
#
# Lo lanzan SUPER+X (monitor activo) y SUPER+Z (región) desde gigishell/keybinds.lua.
#
# EL AVISO ES NUESTRO, no el de hyprshot (`-s`): el suyo no admite identidad ni el hint
# `x-gigishell-archivo`, que da en AGS la acción «Abrir ubicación». Por eso el nombre del fichero
# lo pone este script (`-f`), con su PID para que dos capturas del mismo segundo no se pisen.
# Sin fichero (región cancelada con Escape) no hay aviso.
#
# monitor: AGS oculta la pila de popups, se hace la captura y se vuelven a mostrar. En región no
# se oculta nada: ahí el usuario elige la zona. Va por pedir-ags.sh para que un AGS congelado no
# impida capturar; si este script muere a medias, AGS devuelve los popups solo (tope de 5 s).
modo=${1:?falta el modo: monitor o region}
carpeta=${2:?falta la carpeta de destino}
pedir=${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/pedir-ags.sh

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
nombre="$(date +%Y-%m-%d-%H%M%S)_$$_hyprshot.png"
ruta="${carpeta%/}/$nombre"
ocultos=false

# Cada captura de monitor tiene el bloqueo compartido mientras dura. Solo la última lo consigue en
# exclusiva y devuelve los popups: así no reaparecen en mitad de otra captura, y ninguna espera a
# la anterior (hyprshot tarda más de 1 s, y la imagen sería de otro momento).
mostrar_popups() {
    [[ "$ocultos" == true ]] || return 0
    ocultos=false
    flock -n -E 75 -x 9 2>/dev/null
    [[ $? == 75 ]] || "$pedir" mostrar-popups-captura >/dev/null 9>&-
}
trap mostrar_popups EXIT

if [[ "$modo" == monitor ]]; then
    estado="${XDG_RUNTIME_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}}/gigishell"
    # Sin bloqueo se captura igual.
    mkdir -p -- "$estado" && exec 9>"$estado/captura-pantalla.lock" && flock -s 9
    if "$pedir" ocultar-popups-captura >/dev/null 9>&-; then
        ocultos=true
        # Un frame para que GTK desmapee la capa y Hyprland pinte sin ella.
        sleep 0.1
    fi
fi

# hyprshot captura en segundo plano y puede terminar ANTES de que grim escriba el PNG (en región,
# siempre: sale en cuanto se cierra slurp). Su salida no se cierra hasta que acaba también ese
# proceso, así que se espera a las dos cosas. Su código no sirve: da 1 aunque guarde la captura.
exec {salida}< <(exec hyprshot -s "${argumentos[@]}" -o "$carpeta" -f "$nombre" 9>&-)
wait "$!"
IFS= read -r -d '' -t 5 -u "$salida" _
exec {salida}<&-

# Los popups vuelven ANTES del aviso, para que salga en el momento.
mostrar_popups
exec 9>&-

[[ -s "$ruta" ]] || exit 0
# `-i` da la miniatura.
avisar_archivo_pantalla captura.guardada "Captura guardada" "$ruta" -i "$ruta"
