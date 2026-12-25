#!/usr/bin/env bash
# accion-energia.sh y lib/inhibidor.sh: un apagado rechazado por «Bloquear apagado» no puede
# fallar en silencio, y cada verbo mira el bloqueo que le toca.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat grep
anotar notify-send
falso systemctl "echo \"systemctl \$*\" >> '$REG'; exit \$(cat '$T/rc')"
falso busctl "printf 's \"%s\"\n' \"\$(cat '$T/bloqueo')\""

correr() {   # <rc de systemctl> <BlockInhibited> <verbo>
    echo "$1" > "$T/rc"; echo "$2" > "$T/bloqueo"; limpiar_registro
    aislado "$BASH_REAL" "$GUIONES/accion-energia.sh" "$3" >/dev/null 2>&1; rc=$?
}

correr 0 sleep:shutdown poweroff
igual "orden aceptada: sin aviso" "0 systemctl poweroff" "$rc $(registro)"

for caso in poweroff:shutdown reboot:shutdown suspend:sleep hibernate:sleep; do
    verbo=${caso%:*} tipo=${caso#*:}
    correr 4 "$tipo" "$verbo"
    igual "$verbo rechazado: conserva el código" 4 "$rc"
    contiene "$verbo bloqueado por $tipo: avisa" 'notify-send .*energia\.apagado-bloqueado' "$(registro)"
    correr 4 handle-power-key:handle-lid-switch "$verbo"
    no_contiene "$verbo falla por otra cosa: no culpa al bloqueo" 'notify-send' "$(registro)"
done
correr 1 shutdown suspend
no_contiene "bloquear solo el apagado no explica un fallo al suspender" 'notify-send' "$(registro)"
correr 1 sleep:shutdown suspend
contiene "bloqueo doble, como el de Wake up" 'notify-send' "$(registro)"

correr 0 "" borrar
igual "verbo desconocido: no toca systemctl" "2 " "$rc $(registro)"
fin
