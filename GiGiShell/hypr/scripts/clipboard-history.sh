#!/usr/bin/env bash
# Gestiona el historial de cliphist y abre su selector de Rofi.

scripts="$(dirname -- "${BASH_SOURCE[0]}")"
# shellcheck source=lib/portapapeles.sh
source "$scripts/lib/portapapeles.sh" || exit 1
# shellcheck source=rofi-control.sh
source "$scripts/rofi-control.sh" || exit 1

limite_historial=500
# Reconoce watchers con límites anteriores para relevarlos sin borrar el historial.
watch_re="(^|/)wl-paste --watch cliphist store([[:space:]]+-max-items[[:space:]]+[0-9]+)?$"
watch_re_actual="(^|/)wl-paste --watch cliphist store[[:space:]]+-max-items[[:space:]]+$limite_historial$"

case "${1:-}" in
    start)
        preferencia_portapapeles_es clipboardHistory false && exit 0
        pgrep -f "$watch_re_actual" >/dev/null && exit 0
        # Si quedó un watcher con un límite anterior, sustituirlo sin borrar la
        # base. `stop` no sirve aquí porque también ejecuta `cliphist wipe`.
        pkill -f "$watch_re" 2>/dev/null || true
        # setsid --fork: nueva sesión + fork, el watcher queda reparentado a init
        # y NO muere aunque AGS/Hyprland reinicien.
        setsid --fork wl-paste --watch cliphist store \
            -max-items "$limite_historial" >/dev/null 2>&1
        ;;
    persistir)
        command -v wl-clip-persist >/dev/null 2>&1 || exit 0
        pgrep -x wl-clip-persist >/dev/null && exit 0
        # Solo la selección normal: con la primaria (`both`) re-servir cada
        # arrastre de ratón rompe la selección de texto en algunas apps.
        setsid --fork wl-clip-persist --clipboard regular >/dev/null 2>&1
        ;;
    stop)
        pkill -f "$watch_re" 2>/dev/null || true
        cerrar_selector_rofi portapapeles 2>/dev/null || true
        command -v cliphist >/dev/null 2>&1 && cliphist wipe
        ;;
    picker)
        alternar_selector_rofi portapapeles && exit 0
        preferencia_portapapeles_es clipboardHistory false && exit 0
        tema_busqueda=$(< "$scripts/lib/portapapeles.rasi") || exit 1
        relevar_rofi || exit 1

        # {input}/{output}/{size} se sustituyen antes de que Rofi separe el comando.
        comando_miniatura="\"$scripts/miniatura-portapapeles.sh\" \"{input}\" \"{output}\" \"{size}\""
        sel="$(cliphist list | LC_ALL=C awk -F '\t' -f "$scripts/lib/filas-portapapeles.awk" |
            rofi -dmenu -display-columns 2 \
                -show-icons \
                -preview-cmd "$comando_miniatura" \
                -kb-row-select Right \
                -kb-move-char-forward Control+f \
                -matching fuzzy \
                -case-smart \
                -theme-str "$tema_busqueda")" || exit 0
        # Rofi devuelve también lo tecleado a mano; sin «id<tab>» no se restaura, o wl-copy
        # vaciaría el portapapeles. No lo sustituyas por -no-custom: con el historial vacío
        # rofi saldría sin mostrar la ventana.
        [[ "$sel" =~ ^[0-9]+$'\t' ]] || exit 0
        restaurar_entrada_portapapeles "$sel"
        ;;
    *)
        echo "Uso: $0 {start|stop|picker|persistir}" >&2
        exit 2
        ;;
esac
