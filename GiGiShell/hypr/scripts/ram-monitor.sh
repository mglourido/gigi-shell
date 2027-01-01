#!/usr/bin/env bash
# RAM monitor daemon — notifies only when free RAM gets genuinely low, with
# hysteresis so it doesn't flap. Uses MemAvailable (kernel's own "usable
# without swapping" estimate — accounts for reclaimable cache, unlike a raw
# used-% figure) and absolute thresholds, since a fixed used-% (e.g. 85%) means
# very different things on a 4GB laptop vs. a 32GB workstation.
#
# Perf: /proc/meminfo is parsed with a bash builtin read loop — no awk fork
# per tick. The poll interval is adaptive: it widens when RAM is comfortably
# above the warning line, and only tightens up when getting close to it.

# Ajuste "Monitor de memoria RAM" (Ajustes > Sistema > Supervisión). Se lee UNA vez al
# arrancar: apagado, el script sale y no queda nada sondeando. AGS lo aplica en el acto
# (lo mata al apagarlo y lo relanza al encenderlo), así que no hace falta releerlo.
# Sin `//` de jq: trataría un `false` literal como ausente (ver temp-monitor.sh).
if command -v jq >/dev/null 2>&1; then
    enabled=$(jq -r 'if has("ramMonitor") then (.ramMonitor|tostring) else "true" end' \
        "${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json" 2>/dev/null)
    [[ "$enabled" == "false" ]] && exit 0
fi

WARN_AVAILABLE_MB=2048   # avisar cuando lo disponible cae a esto o menos
COOL_AVAILABLE_MB=3072   # no re-armar el aviso hasta que suba a esto o más (histéresis)
NEAR_MARGIN_MB=1024      # a <= WARN+este margen, sondear más seguido

POLL_ACTIVE=10   # cerca del umbral — responsivo
POLL_IDLE=30     # con margen de sobra — menos despertares, nada agresivo

# Esperas alineadas al reloj (lib/espera.sh): despierta en los múltiplos de su
# periodo, a la vez que el resto de monitores, y sin fork de `sleep`. Sin la
# librería, el `sleep` de siempre: peor sincronizado, pero sigue vigilando.
# shellcheck source=lib/espera.sh
source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/espera.sh" 2>/dev/null \
    || esperar_alineado() { sleep "$1"; }

ram_alerted=false

# Sets globals $mem_total_mb and $mem_avail_mb. Bash builtin loop over
# /proc/meminfo — no subprocess fork (MemAvailable is always among the first
# few lines, so the early `break` keeps this effectively O(1)).
read_meminfo() {
    local key val kb
    mem_total_mb=0
    while IFS=':' read -r key val; do
        case "$key" in
            MemTotal)
                kb=${val%kB}; kb=${kb// /}
                mem_total_mb=$(( kb / 1024 ))
                ;;
            MemAvailable)
                kb=${val%kB}; kb=${kb// /}
                mem_avail_mb=$(( kb / 1024 ))
                break
                ;;
        esac
    done < /proc/meminfo
}

NOTIF_APP="Memoria"
# shellcheck source=lib/notif.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la IDENTIDAD del aviso (deja de poder configurarse por
    # separado en Ajustes > Notificaciones > Sistema), pero NO el aviso: eso sería peor.
    notificar() {
        shift
        local -a _a=(); [[ -n "${NOTIF_APP:-}" ]] && _a=(-a "$NOTIF_APP")
        notify-send -h string:x-gigishell-source:system "${_a[@]}" "$@"
    }
fi

send_notif() {
    notificar "$1" \
        --urgency="$2" \
        --icon="$3" \
        --expire-time=15000 \
        "$4" "$5"
}

while true; do
    read_meminfo
    used_pct=$(( (mem_total_mb - mem_avail_mb) * 100 / mem_total_mb ))

    if (( mem_avail_mb <= WARN_AVAILABLE_MB )) && [[ "$ram_alerted" == false ]]; then
        send_notif ram.baja critical dialog-warning \
            "RAM muy baja: ${mem_avail_mb}MB disponibles" \
            "$(( mem_total_mb / 1024 ))GB totales, ${used_pct}% en uso. Considera cerrar aplicaciones."
        ram_alerted=true
    elif (( mem_avail_mb >= COOL_AVAILABLE_MB )) && [[ "$ram_alerted" == true ]]; then
        send_notif ram.normalizada normal dialog-information \
            "RAM normalizada" \
            "${mem_avail_mb}MB disponibles (${used_pct}% en uso)."
        ram_alerted=false
    fi

    if (( mem_avail_mb <= WARN_AVAILABLE_MB + NEAR_MARGIN_MB )); then
        esperar_alineado "$POLL_ACTIVE"
    else
        esperar_alineado "$POLL_IDLE"
    fi
done
