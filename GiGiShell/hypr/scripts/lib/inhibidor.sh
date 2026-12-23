# shellcheck shell=bash
# lib/inhibidor.sh — ¿hay un inhibidor de logind en modo block? Se SOURCEA.
#
#   energia_bloqueada shutdown   # apagar y reiniciar
#   energia_bloqueada sleep      # suspender e hibernar
#
# Se pregunta a logind y no a un fichero de AGS: es quien va a aceptar o rechazar la
# orden. Si no contesta, «no bloqueada»: se intenta la acción y decide systemctl.
energia_bloqueada() {
    busctl --system get-property org.freedesktop.login1 /org/freedesktop/login1 \
        org.freedesktop.login1.Manager BlockInhibited 2>/dev/null |
        grep -Eq "[\":]$1[\":]"
}
