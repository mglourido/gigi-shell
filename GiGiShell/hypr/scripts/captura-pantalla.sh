#!/usr/bin/env bash
# captura-pantalla.sh <monitor|region> <carpeta> — captura de pantalla y su aviso.
#
# Lo lanzan SUPER+X (monitor activo) y SUPER+Z (región) desde gigishell/keybinds.lua.
#
# EL AVISO ES NUESTRO, no el de hyprshot (`-s`). El de hyprshot no se puede configurar: ni
# identidad (`x-gigishell-event`) ni el hint `x-gigishell-archivo`, que es lo que da en AGS la
# acción «Abrir ubicación» (ver ags/modulos/notificaciones/procesamiento/ubicacionArchivo.ts).
# Por eso el nombre del fichero lo pone este script (`-f`): es la única forma de saber cuál se
# ha guardado. Sin fichero (región cancelada con Escape) no hay aviso.
#
# monitor: AGS oculta la pila de popups, se hace la captura y se vuelven a mostrar. No se usa la
# regla de capa `no_screen_share`: Hyprland no omite la capa, pinta un rectángulo negro en su
# sitio (medido con grim). En región no se oculta nada: ahí el usuario elige la zona.
#
# Va por pedir-ags.sh: con AGS congelado, `ags request` esperaría sin límite y la captura no
# llegaría a hacerse. Si AGS no contesta, se captura igual (con lo que haya en pantalla). Si este
# script muere a medias, AGS devuelve los popups solo (tope de 5 s).
#
# `hyprshot` sale con código 1 aunque guarde la captura (de siempre): se mira el fichero, no rc.
modo=${1:?falta el modo: monitor o region}
carpeta=${2:?falta la carpeta de destino}
pedir=${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/pedir-ags.sh

NOTIF_APP="Escritorio"
# shellcheck source=lib/notif.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la identidad del aviso, no el aviso (como en grabar-pantalla.sh).
    notificar() { shift; notify-send -h string:x-gigishell-source:system -a "$NOTIF_APP" "$@"; }
fi

mkdir -p "$carpeta" || exit 1
nombre="$(date +%Y-%m-%d-%H%M%S)_hyprshot.png"
ruta="${carpeta%/}/$nombre"

case "$modo" in
    monitor)
        ocultos=false
        if "$pedir" ocultar-popups-captura >/dev/null; then
            ocultos=true
            trap '"$pedir" mostrar-popups-captura >/dev/null' EXIT
            # Un frame para que GTK desmapee la capa y Hyprland pinte sin ella (la capa no se
            # anima: `animation = "none"` en gigishell/reglas.lua).
            sleep 0.1
        fi
        hyprshot -s -m output -m active -o "$carpeta" -f "$nombre"
        # Los popups vuelven ANTES del aviso, para que «Captura guardada» salga en el momento y
        # no al terminar el script.
        if [[ "$ocultos" == true ]]; then
            "$pedir" mostrar-popups-captura >/dev/null
            trap - EXIT
        fi
        ;;
    region)
        hyprshot -s -m region -o "$carpeta" -f "$nombre"
        ;;
    *)
        printf 'captura-pantalla: modo desconocido: %s (monitor o region)\n' "$modo" >&2
        exit 2
        ;;
esac

[[ -s "$ruta" ]] || exit 0
command -v notify-send >/dev/null 2>&1 || exit 0
# `-i` da la miniatura; el hint, la acción «Abrir ubicación» del shell.
notificar captura.guardada -u normal -i "$ruta" \
    -h "string:x-gigishell-archivo:$ruta" \
    "Captura guardada" "$ruta" 2>/dev/null || true
