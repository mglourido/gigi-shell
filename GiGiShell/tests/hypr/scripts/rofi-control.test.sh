#!/usr/bin/env bash
# rofi-control.sh: qué línea de comandos reconoce cada selector y cuánto espera el relevo al pidfile.
# Que cada script abra, cierre o releve su selector se prueba en su propio test.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash env grep

# pgrep/pkill sobre una lista inventada de procesos del usuario, evaluando el patrón de verdad.
# Sin `-u $UID` no ven nada. Con -x, Rofi sigue vivo las primeras $VIDAS consultas.
falso pgrep "[[ \$1 == -u && \$2 == \$UID ]] || exit 3
[[ \$3 == -f ]] && exec grep -Eq -- \"\$4\" '$T/procesos'
n=0; [[ -f '$T/consultas' ]] && read -r n < '$T/consultas'
echo \$((n + 1)) > '$T/consultas'
(( n < \${VIDAS:-0} ))"
falso pkill "printf 'pkill %s\n' \"\$*\" >> '$REG'
[[ \$1 == -u && \$2 == \$UID ]] || exit 3
[[ \$3 == -f ]] && grep -Ev -- \"\$4\" '$T/procesos' > '$T/quedan'
exit \${RC_PKILL:-0}"
falso sleep "printf 'sleep %s\n' \"\$1\" >> '$REG'"

control() { aislado "$GUIONES/rofi-control.sh" "$@"; }

# selector | 0 si es el suyo, 1 si no | línea de comandos del proceso
while IFS='|' read -r selector esperado linea; do
    printf '%s\n' "$linea" > "$T/procesos"
    control abierto "$selector"
    igual "$selector ante «$linea»" "$esperado" "$?"
done <<'FIN'
apps|0|rofi -show drun
apps|0|/usr/bin/rofi -show drun -display-drun Apps
apps|1|rofi -show drunx
apps|1|sh -c rofi -show drun
apps|1|rofi -dmenu -display-columns 2
portapapeles|0|rofi -dmenu -display-columns 2 -i
portapapeles|1|rofi -dmenu -display-columns 21
portapapeles|1|rofi -show drun
emojis|0|rofi -dmenu -theme /x/rofi/emoji-grid.rasi -i
emojis|0|rofi -dmenu -theme "/x/rofi/emoji-grid.rasi"
emojis|1|rofi -dmenu -theme /x/rofi/emoji-grid.rasi.bak
emojis|1|rofi -show drun
FIN

control abierto otro; igual "un selector desconocido se rechaza" 2 "$?"
control otra-orden; igual "una orden desconocida se rechaza" 2 "$?"

printf '%s\n' 'rofi -show drun' 'rofi -dmenu -display-columns 2' > "$T/procesos"
control cerrar apps; igual "cerrar sale bien" 0 "$?"
igual "cierra solo el suyo" 'rofi -dmenu -display-columns 2' "$(< "$T/quedan")"

aislado RC_PKILL=1 "$GUIONES/rofi-control.sh" alternar apps
igual "alternar tolera que Rofi se cierre entre la consulta y la señal" 0 "$?"

relevar() { limpiar_registro; rm -f "${T:?}/consultas"; aislado VIDAS="$1" "$GUIONES/rofi-control.sh" relevar; }
relevar 2; igual "el relevo termina cuando se libera el pidfile" 0 "$?"
veces "y espera solo mientras Rofi sigue vivo" 1 '^sleep ' "$(registro)"
contiene "cierra solo el Rofi propio" "^pkill -u $UID -x rofi\$" "$(registro)"
relevar 999; igual "falla si Rofi no libera el pidfile" 1 "$?"
veces "tras veinte esperas" 20 '^sleep 0\.05$' "$(registro)"

fin
