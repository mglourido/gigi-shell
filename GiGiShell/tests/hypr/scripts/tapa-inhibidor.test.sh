#!/usr/bin/env bash
# tapa-inhibidor.sh: qué bloqueo toma, atado a qué, y que relanzarlo no apile otro.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat head grep
falso systemd-inhibit "printf 'systemd-inhibit %s\n' \"\$*\" >> '$REG'"
# pgrep falso: -x Hyprland responde el pid de $T/hypr; -f casa la expresión contra $T/procesos.
falso pgrep "if [[ \$1 == -x ]]; then cat '$T/hypr' 2>/dev/null; else grep -Eq -- \"\$2\" '$T/procesos' 2>/dev/null; fi"
correr() { limpiar_registro; aislado "$BASH_REAL" "$GUIONES/tapa-inhibidor.sh" >/dev/null 2>&1; registro; }

igual "fuera de Hyprland no toma la tapa (logind la conserva)" "" "$(correr)"
printf '4242\n4243\n' > "$T/hypr"
salida=$(correr)
contiene "bloquea solo la tapa" '^systemd-inhibit --what=handle-lid-switch .*--mode=block' "$salida"
contiene "y muere con Hyprland" 'tail --pid=4242 -f /dev/null$' "$salida"
# La guarda tiene que reconocer la línea de órdenes que el propio script lanza.
printf '%s\n' "$salida" > "$T/procesos"
igual "con el inhibidor puesto no apila otro" "" "$(correr)"
fin
