#!/usr/bin/env bash
# gestos.sh: encender, apagar y explicar por qué no arranca. El «python» del venv es un demonio de
# mentira (toma el cerrojo y publica el estado como gestos.py); no se abre ninguna cámara.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat tr grep rm mkdir dirname seq sleep setsid sed tail id
anotar notify-send
DATOS=$CASA/.local/share/gigishell/gestos
VENV=$DATOS/venv/bin
ESTADO=$CASA/.config/gigishell/gestos-estado.json
CERROJO=$RUN/gigishell-gestos.lock
mkdir -p "$VENV"

parar_falsos() {
    local p
    for p in $(cat "$T/pids" 2>/dev/null); do kill -KILL "$p" 2>/dev/null; done
}
trap 'parar_falsos; rm -rf "${T:?}"' EXIT

# demonio CUERPO → el «python» del venv. Apunta su PID para no dejar ninguno vivo.
demonio() {
    cat > "$VENV/python" <<FIN
#!$BASH_REAL
echo \$\$ >> '$T/pids'
cerrojo() { echo \$\$ > '$CERROJO'; }
publicar() { printf '%s\n' "\$1" > '$ESTADO'; }
en_marcha() { while :; do sleep 0.1; done; }
$1
FIN
    chmod +x "$VENV/python"
}
gestos() { aislado "$BASH_REAL" "$GUIONES/gestos.sh" "$@" 2>"$T/err"; }
motivo() { grep -o '"motivo":.*' "$ESTADO" 2>/dev/null; }

igual "apagado de entrada" off "$(gestos estado)"

# ── Sin entorno o sin modelo: se dice, y el estado lo explica ────────────────
limpiar_registro
gestos on; igual "sin venv no arranca" 1 $?
contiene "avisa de lo que falta" 'gestos\.no-disponible .*Falta el entorno' "$(registro)"
contiene "Ajustes puede explicarlo" '"activo":false.*"motivo":"Falta el entorno' "$(cat "$ESTADO")"
demonio 'exit 0'
limpiar_registro
gestos on; igual "sin modelo no arranca" 1 $?
contiene "avisa del modelo" 'Falta el modelo' "$(registro)"
: > "$DATOS/hand_landmarker.task"

# ── Encender, alternar y apagar ──────────────────────────────────────────────
demonio 'cerrojo
publicar "{\"activo\": true, \"estado\": \"buscando\"}"
en_marcha'
limpiar_registro
gestos; igual "el atajo enciende" 0 $?
salida=$(gestos estado)
contiene "queda en marcha" '^on [0-9]+$' "$salida"
pid=${salida#on }
gestos on; igual "encender dos veces no lanza otro" 1 "$(grep -c . "$T/pids")"
gestos; igual "el atajo apaga" off "$(gestos estado)"
[[ -d /proc/$pid ]] && [[ $(< "/proc/$pid/stat") != *') Z '* ]] && fallo "apagar deja el demonio (y la cámara) vivo" "$pid"
contiene "deja el indicador apagado" '"activo":false' "$(cat "$ESTADO")"
igual "sin avisos si todo va bien" "" "$(registro)"

# ── Un cerrojo huérfano que señala a otro proceso no lo mata ─────────────────
sleep 30 & ajeno=$!
echo "$ajeno" >> "$T/pids"
echo "$ajeno" > "$CERROJO"
igual "un PID reciclado no es el demonio" off "$(gestos estado)"
gestos off
kill -0 "$ajeno" 2>/dev/null || fallo "apagar mató un proceso que no era el suyo"

# ── Arranque lento: todavía no ha tomado el cerrojo y ya tiene que esperarse ──
demonio 'sleep 1
cerrojo
publicar "{\"activo\": true}"
en_marcha'
limpiar_registro
gestos on; igual "un arranque lento no se da por fallido" 0 $?
igual "ni se avisa de un fallo que no lo es" "" "$(registro)"
gestos off

# ── No cuaja ─────────────────────────────────────────────────────────────────
demonio 'cerrojo
publicar "{\"activo\": false, \"motivo\": \"la está usando otra app\"}"
exit 2'
limpiar_registro
TOPE=6 gestos on; igual "el demonio se rinde" 1 $?
contiene "se conserva su motivo" 'otra app' "$(motivo)"
igual "él ya avisó: no se duplica" "" "$(registro)"

demonio 'echo "ImportError: no module named mediapipe" >&2
exit 1'
limpiar_registro
TOPE=6 gestos on; igual "muere antes de poder explicarse (sin esperar los 8 s)" 1 $?
contiene "se enseña el final del registro" 'gestos\.no-disponible .*ImportError' "$(registro)"

gestos otra; igual "uso incorrecto" 2 $?
fin
