#!/usr/bin/env bash
#
# Selector de emojis para Hyprland. Reutiliza el tema de Rofi del lanzador y
# del portapapeles, pero presenta los resultados en cuadrícula.
#
# `clipboard` copia el emoji, simula Shift+Insert y restaura después tanto el
# portapapeles como la selección primaria. Es más fiable que escribir Unicode
# directamente en aplicaciones como Firefox y no destruye lo que había copiado.

set -uo pipefail

scripts="$(dirname -- "${BASH_SOURCE[0]}")"
# shellcheck source=rofi-control.sh
source "$scripts/rofi-control.sh" || exit 1
alternar_selector_rofi emojis && exit 0

NOTIF_APP="Escritorio"
# shellcheck source=lib/notif.sh
if ! source "$scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la IDENTIDAD del aviso (deja de poder configurarse por
    # separado en Ajustes > Notificaciones > Sistema), pero NO el aviso: eso sería peor.
    notificar() {
        shift
        local -a _a=(); [[ -n "${NOTIF_APP:-}" ]] && _a=(-a "$NOTIF_APP")
        notify-send -h string:x-gigishell-source:system "${_a[@]}" "$@"
    }
fi

for comando in rofimoji rofi wl-copy wl-paste wtype; do
    if ! command -v "$comando" >/dev/null 2>&1; then
        notificar emojis.no-disponible \
            "Selector de emojis no disponible" \
            "Falta '$comando'. Ejecuta bin/preflight.sh --installed para revisar la instalación." \
            2>/dev/null || true
        exit 1
    fi
done

relevar_rofi || exit 1

# rofi-control.sh identifica este selector por el tema.
ruta_tema="${XDG_CONFIG_HOME:-"$HOME/.config"}/rofi/emoji-grid.rasi"
# Rofimoji usa shlex para separar los argumentos, por eso va la ruta absoluta.
# La búsqueda normal usa las descripciones ocultas y exige subcadenas contiguas.
argumentos_selector="-matching normal -case-smart -l 5 -fixed-num-lines -kb-row-left Left -kb-row-right Right -kb-move-char-back Control+b -kb-move-char-forward Control+f -theme \"$ruta_tema\""

rofimoji \
    --selector rofi \
    --clipboarder wl-copy \
    --typer wtype \
    --action clipboard \
    --files emojis \
    --skin-tone ask \
    --hidden-descriptions \
    --max-recent 0 \
    --prompt "Buscar emojis" \
    --selector-args="$argumentos_selector"
