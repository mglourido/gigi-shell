#!/usr/bin/env bash
# accion-energia.sh — `systemctl <verbo>` que avisa si el apagado está bloqueado.
#
#   accion-energia.sh poweroff|reboot|suspend|hibernate
#
# Con «Bloquear apagado» del Wake up (ags/servicios/energia/inhibidorApagado.ts) quien
# rechaza la orden es logind, no este script. Pero `systemctl` lanzado desde el menú o el
# botón falla por un stderr que nadie ve, y parecería que el botón no funciona.

case "${1:-}" in
    poweroff | reboot) tipo=shutdown ;;
    suspend | hibernate) tipo=sleep ;;
    *)
        echo "uso: ${0##*/} {poweroff|reboot|suspend|hibernate}" >&2
        exit 2
        ;;
esac

systemctl "$1" && exit 0
rc=$?

# shellcheck source=lib/inhibidor.sh
source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/inhibidor.sh"
if energia_bloqueada "$tipo"; then
    # shellcheck source=lib/notif.sh
    source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh"
    notificar energia.apagado-bloqueado -u normal "Apagado bloqueado" \
        "Desactiva «Bloquear apagado» en Wake up (menú del logo Arch). Si no está activado, lo impide otro programa: systemd-inhibit --list."
fi
exit "$rc"
