#!/usr/bin/env bash
# wifi-monitor.sh: transiciones de `nmcli monitor`, portal cautivo y equipos sin wifi.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat awk grep
anotar notify-send
S=$T/net
copiar wifi-monitor.sh '/sys/class/net/*/wireless' "$S/*/wireless"
falso nmcli "
case \"\$*\" in
    '-t -f DEVICE,TYPE device') cat '$T/interfaces' ;;
    '-t -f DEVICE,STATE,IP4-CONNECTIVITY device status') cat '$T/estado' ;;
    '-g GENERAL.CONNECTION device show wl0') echo 'Red Inventada' ;;
    monitor) cat '$T/eventos' ;;
esac"
# El `sleep 2` de antes de relanzar `nmcli monitor` marca el final de la prueba.
falso sleep "echo \"sleep \$1\" >> '$REG'; [[ \$1 != 2 ]] || kill \$PPID"
correr() { limpiar_registro; aislado "$BASH_REAL" "$COPIA" >/dev/null 2>"$T/err"; registro; }

printf 'lo:loopback\np2p0:wifi-p2p\nwl0:wifi\n' > "$T/interfaces"
echo 'wl0:connected:full' > "$T/estado"
printf '%s\n' 'wl0: connected' 'eth0: disconnected' 'wl0: disconnected' 'wl0: disconnected' \
    'wl0: connecting (configuring)' 'wl0: connected' 'wl0: connected' > "$T/eventos"
salida=$(correr)
igual "una caída y una reconexión, sin repetidos ni ruido de otras interfaces" \
    "wifi.desconectado wifi.reconectado" "$(eventos)"
contiene "nombra la red" 'Red: Red Inventada' "$salida"

printf 'eth0:connected:full\nwl0:connected:portal\n' > "$T/estado"
printf '%s\n' "Connectivity is now 'portal'" "Connectivity is now 'limited'" > "$T/eventos"
correr >/dev/null
igual "portal cautivo: una sola vez" "wifi.portal-cautivo" "$(eventos)"
printf 'eth0:connected:portal\nwl0:connected:full\n' > "$T/estado"
correr >/dev/null
igual "el portal del cable no es cosa de este monitor" "" "$(eventos)"

: > "$T/interfaces"
igual "sin antena: sale en silencio y sin esperar" "" "$(correr)"
mkdir -p "$S/wl0/wireless"
salida=$(correr)
veces "con antena y sin interfaz espera 30 s" 30 '^sleep 1$' "$salida"
contiene "y entonces avisa" 'wifi\.sin-interfaz' "$salida"
fin
