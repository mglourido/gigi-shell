#!/usr/bin/env bash
# Combina las sesiones del portal y los grabadores locales para el indicador de AGS.
directorio_guion=$(dirname -- "${BASH_SOURCE[0]}")
# shellcheck source=lib/screencast-pipewire.sh
source "$directorio_guion/lib/screencast-pipewire.sh" || exit 1
# shellcheck source=lib/screencast-procesos.sh
source "$directorio_guion/lib/screencast-procesos.sh" || exit 1
# shellcheck source=lib/screencast-estado.sh
source "$directorio_guion/lib/screencast-estado.sh" || exit 1

PREFERENCIAS="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json"
SALIDA="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/screencast.json"

INTERVALO=3       # segundos entre sondeos de grabadores
ESPERA_EVENTOS=0.3 # calma tras un evento de PipeWire antes de recalcular

# Esperas alineadas al reloj (lib/espera.sh): el sondeo de grabadores cae en los
# múltiplos de INTERVALO, a la vez que el resto de monitores y el tic de AGS, en
# vez de en una fase propia. Sin la librería, plazos fijos sin alinear.
# shellcheck source=lib/espera.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/espera.sh" 2>/dev/null; then
    esperar_alineado() { sleep "$1"; }
    segundos_hasta_alineado() { espera_alineada=$1; }
fi

# jq construye el JSON (escapa bien los nombres); pw-dump es la fuente del estado.
command -v jq      >/dev/null 2>&1 || { echo "[screencast-monitor] falta jq" >&2; exit 0; }
command -v pw-dump >/dev/null 2>&1 || { echo "[screencast-monitor] falta pw-dump" >&2; exit 0; }

# ── Preferencia (una sola lectura) ────────────────────────────────────────────
habilitado=true
if [[ -r "$PREFERENCIAS" ]]; then
    # `.k // true` sería incorrecto para un false literal (jq trata false como
    # ausente), de ahí el has()/tostring explícito.
    habilitado=$(jq -r 'if has("screencastIndicator") then (.screencastIndicator|tostring) else "true" end' "$PREFERENCIAS" 2>/dev/null) || habilitado=true
fi
[[ "$habilitado" == "false" ]] && { rm -f "$SALIDA"; exit 0; }

mkdir -p "$(dirname "$SALIDA")"

# ── Apagado limpio ────────────────────────────────────────────────────────────
# El toggle maestro apaga esto con `pkill -f screencast-monitor.sh`. Matamos el
# coproceso de eventos Y sus hijos (pw-mon, awk) y borramos el JSON, para no dejar
# el icono encendido tras apagar la función.
pids=()
_al_terminar() {
    for p in "${pids[@]}"; do
        pkill -P "$p" 2>/dev/null
        kill "$p" 2>/dev/null
        wait "$p" 2>/dev/null
    done
    rm -f "$SALIDA" "$SALIDA".tmp.*
    exit 0
}
trap _al_terminar TERM INT

# ── Estado: quién está capturando ─────────────────────────────────────────────
# Imprime una línea `kind<TAB>app` por captura activa. Sin capturas, no imprime nada.

estado_portal=""
estado_grabadores=""

actualizar_portal() {
    estado_portal=$(fuentes_portal)
    emitir
}

actualizar_grabadores() {
    fuentes_grabadores
    emitir
}

iniciar_monitor_pipewire() {
    # El toggle usa `pkill -f screencast-monitor.sh`. Un coproceso Bash normal
    # heredaría ese argv y recibiría TERM a la vez que el padre, pudiendo dejar
    # pw-mon huérfano antes de que el trap lo limpiara. El argv independiente
    # hace que solo el coordinador reciba la señal y cierre sus hijos en orden.
    export -f eventos_video_pipewire
    coproc EVENTOS_PIPEWIRE { exec -a gigishell-screencast-events bash -c eventos_video_pipewire; }
    fd_eventos_pipewire=${EVENTOS_PIPEWIRE[0]}
    pid_eventos_pipewire=$EVENTOS_PIPEWIRE_PID
    pids=("$pid_eventos_pipewire")
}

# ── Coordinador ───────────────────────────────────────────────────────────────
# El coproceso se inicia antes del estado inicial para no perder un alta/baja
# entre el primer pw-dump y la suscripción. El pequeño margen permite que pw-mon
# termine de registrar el grafo actual; sus señales quedan esperando en el pipe.
if command -v pw-mon >/dev/null 2>&1; then
    iniciar_monitor_pipewire
    sleep "$ESPERA_EVENTOS"
fi

estado_portal=$(fuentes_portal)
fuentes_grabadores
emitir

if ! command -v pw-mon >/dev/null 2>&1; then
    # Sin pw-mon degradamos a un único sondeo combinado: peor, pero funcional.
    while :; do
        esperar_alineado "$INTERVALO"
        estado_portal=$(fuentes_portal)
        fuentes_grabadores
        emitir
    done
fi

# El plazo de cada `read` se recalcula hasta el PRÓXIMO múltiplo de INTERVALO, así
# que un evento de PipeWire no corre la fase del sondeo. `bloque` (epoch/INTERVALO)
# evita la inanición: si los eventos llegan más seguido que INTERVALO, el `read`
# nunca agotaría su plazo, y al cambiar de bloque se sondea igualmente.
printf -v ahora '%(%s)T' -1
bloque_revisado=$(( ahora / INTERVALO ))
while :; do
    segundos_hasta_alineado "$INTERVALO"
    if IFS= read -r -t "$espera_alineada" -u "$fd_eventos_pipewire" _evento; then
        # Debounce real: cada señal reinicia el plazo; se recalcula una sola vez
        # cuando pasan ESPERA_EVENTOS segundos sin otro evento de vídeo.
        while IFS= read -r -t "$ESPERA_EVENTOS" -u "$fd_eventos_pipewire" _evento; do :; done
        actualizar_portal
    elif (( $? <= 128 )) && ! kill -0 "$pid_eventos_pipewire" 2>/dev/null; then
        # Si PipeWire se reinicia, no dejamos morir el indicador: sincronizamos
        # el estado, recogemos el coproceso anterior y volvemos a suscribirnos.
        wait "$pid_eventos_pipewire" 2>/dev/null
        # Con PipeWire caído, pw-mon muere nada más arrancar: sin esta pausa la
        # resuscripción es un bucle sin freno (cientos de procesos por segundo).
        esperar_alineado "$INTERVALO"
        actualizar_portal
        iniciar_monitor_pipewire
    fi
    printf -v ahora '%(%s)T' -1
    if (( ahora / INTERVALO != bloque_revisado )); then
        bloque_revisado=$(( ahora / INTERVALO ))
        actualizar_grabadores
    fi
done
