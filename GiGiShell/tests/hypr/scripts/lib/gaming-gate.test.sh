#!/usr/bin/env bash
# lib/gaming-gate.sh: cuándo se congela el trabajo de fondo. Ante la duda se TRABAJA: un fallo que
# dejara la puerta cerrada pararía actualizaciones y escáneres para siempre sin que se note.
# shellcheck source=../_aislado.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
utilidades jq mktemp mkfifo rm cat grep
ESTADO=$CASA/.config/gigishell/runtime-state.json
PREFS=$CASA/.config/gigishell/preferences.json
AHORA=$EPOCHSECONDS
estado() {   # gaming foco últimoFoco powerSaveFreeze [pid]
    printf '{"gaming":%s,"gameFocused":%s,"lastGameFocus":%s,"gameScanner":true,"powerSaveFreeze":%s,"powerSave":%s,"pid":%s}' \
        "$1" "$2" "$3" "$4" "$4" "${5:-$$}" > "$ESTADO"
}
# Cada llamada, un proceso nuevo: la preferencia se cachea.
con() { aislado "$BASH_REAL" -c 'source "$HOME/.config/hypr/scripts/lib/gaming-gate.sh"; eval "$1"' x "$1" 2>&1; }
congela() { con 'if _gg_freeze_now; then echo si; else echo no; fi'; }

rm -f "${ESTADO:?}"; igual "sin AGS (sin fichero)" no "$(congela)"
: > "$ESTADO"; igual "fichero vacío" no "$(congela)"
echo '{"gaming":true,"gameFocu' > "$ESTADO"; igual "cortado sin pid" no "$(congela)"
estado true true "$AHORA" true 999999999; igual "AGS muerto con el flag puesto" no "$(congela)"
estado true true "$AHORA" false; igual "jugando" si "$(congela)"
estado false false 0 false; igual "sin juego" no "$(congela)"
estado true false $(( AHORA - 100 )) false; igual "alt-tab dentro de la gracia" si "$(congela)"
estado true false $(( AHORA - 301 )) false; igual "juego aparcado" no "$(congela)"
estado true false 0 false; igual "foco aún sin sellar" si "$(congela)"
echo "{\"gaming\":true,\"pid\":$$}" > "$ESTADO"; igual "fichero sin claves de foco" si "$(congela)"
estado false false 0 true; igual "modo ahorro" si "$(congela)"

# gamingFreeze apagado anula el motivo «juego», no el del ahorro.
echo '{"gamingFreeze":false}' > "$PREFS"
estado true true "$AHORA" false; igual "desactivada en Ajustes" no "$(congela)"
estado true true "$AHORA" true; igual "el ahorro sigue" si "$(congela)"
echo 'roto{' > "$PREFS"; estado true true "$AHORA" false; igual "preferencias rotas: activada" si "$(congela)"
rm -f "${PREFS:?}"

# Con el juego aparcado se duerme hasta el final de la gracia; con foco, el sondeo normal.
estado true false $(( AHORA - 100 )) false
s=$(con '_gg_freeze_now; echo $_gg_wait_secs'); (( s > 190 && s <= 200 )) || fallo "plazo con el juego aparcado: $s"
estado true true "$AHORA" false; igual "plazo con el juego delante" 10 "$(con '_gg_freeze_now; echo $_gg_wait_secs')"

# La puerta: retiene hasta que cambia el estado, y no pierde el trabajo.
estado true true "$AHORA" false
igual "libera al cerrar el juego, tras el margen de reanudación" "duerme 10|duerme 10|duerme 5|sigue" "$(con '
    n=0
    dormir() { printf "duerme %s|" "$1"; (( ++n == 2 )) && printf "{\"gaming\":false,\"pid\":%s}" '"$$"' > "$GAMING_STATE_FILE"; :; }
    GAMING_GATE_SLEEP=dormir; gaming_gate_wait; echo sigue')"
estado false false 0 false
igual "sin juego no duerme" sigue "$(con 'GAMING_GATE_SLEEP=false; gaming_gate_wait; echo sigue')"
# El durmiente propio (read sin fork): agotar el plazo es éxito, o la puerta se abriría sola.
igual "dormir de verdad devuelve 0" 0 "$(con '_gg_sleep 0.1; echo $?')"

# Consultas
estado true false 0 false
igual "abierto pero sin foco" "0 1" "$(con 'hay_juegos_abiertos; a=$?; juego_en_foco; echo "$a $?"')"
estado false false 0 true
igual "ahorro según AGS: activo, inactivo, no se sabe" "0 1 2" "$(con 'ahorro_segun_ags; a=$?
    printf "{\"powerSave\":false,\"pid\":%s}" '"$$"' > "$GAMING_STATE_FILE"; ahorro_segun_ags; b=$?
    rm "$GAMING_STATE_FILE"; ahorro_segun_ags; echo "$a $b $?"')"
fin
