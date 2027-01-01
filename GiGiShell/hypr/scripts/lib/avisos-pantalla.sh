# shellcheck shell=bash

NOTIF_APP="Escritorio"
# shellcheck source=lib/notif.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la identidad del aviso, no el aviso.
    notificar() { shift; notify-send -h string:x-gigishell-source:system -a "$NOTIF_APP" "$@"; }
fi

avisar_pantalla() {
    local evento="$1" urgencia="$2" titulo="$3" cuerpo="$4"
    shift 4
    command -v notify-send >/dev/null 2>&1 || return 0
    notificar "$evento" -u "$urgencia" "$@" "$titulo" "$cuerpo" 2>/dev/null || true
}

avisar_archivo_pantalla() {
    local evento="$1" titulo="$2" ruta="$3"
    shift 3
    avisar_pantalla "$evento" normal "$titulo" "$ruta" "$@" -h "string:x-gigishell-archivo:$ruta"
}
