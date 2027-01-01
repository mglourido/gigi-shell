#!/usr/bin/env bash
# emoji-picker.sh: la segunda pulsación cierra SU rofi y no otro; con otro rofi abierto lo cambia por
# el suyo; si falta una pieza avisa sin cerrar nada.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades grep sleep cat rm dirname
anotar notify-send rofi wl-copy wl-paste wtype
falso rofimoji "printf '%s\n' \"\$@\" > '$T/rofimoji'"
# pgrep -f/-x y pkill sobre una lista de procesos inventada, con los patrones de verdad.
falso pgrep "[[ \$1 == -u ]] && shift 2; [[ \$1 == -x ]] && p=\"^\$2( |\$)\" || p=\$2; grep -Eq -- \"\$p\" '$T/procesos'"
falso pkill "echo \"pkill \$*\" >> '$REG'; [[ \$1 == -u ]] && shift 2; [[ \$1 == -x ]] && : > '$T/procesos'; :"
correr() { limpiar_registro; rm -f "${T:?}/rofimoji"; printf '%s\n' "$@" > "$T/procesos"; aislado "$BASH_REAL" "$GUIONES/emoji-picker.sh" >"$T/sal" 2>&1; }

correr 'rofi -dmenu -theme /x/.config/rofi/emoji-grid.rasi'
igual "segunda pulsación: cierra el suyo y no abre otro" "0:no" "$?:$([[ -e $T/rofimoji ]] && echo si || echo no)"
contiene "por su tema, no todos los rofi" '^pkill -u [0-9]+ -f .*emoji-grid' "$(registro)"
veces "una sola orden" 1 . "$(registro)"

correr 'rofi -show drun'
contiene "otro rofi: se cierra" '^pkill -u [0-9]+ -x rofi' "$(registro)"
contiene "y se abre el selector, con el tema ya resuelto" "^--selector-args=.*-theme \"$CASA/.config/rofi/emoji-grid.rasi\"" "$(cat "$T/rofimoji")"

correr 'bash /x/emoji-picker.sh'
no_contiene "sin rofi abierto no mata nada" pkill "$(registro)"
[[ -e $T/rofimoji ]] || fallo "no abrió el selector"

mv_=$BIN/wtype; rm -f "${mv_:?}"
correr 'rofi -show drun'; igual "falta wtype" 1 "$?"
contiene "avisa de qué falta" "emojis.no-disponible.*Falta 'wtype'" "$(registro)"
no_contiene "y no cierra el rofi abierto" pkill "$(registro)"
fin
