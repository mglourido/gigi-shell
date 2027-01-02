#!/usr/bin/env bash
# bt-monitor.sh: avisa de las pérdidas inesperadas y calla las que pide el propio usuario.
# dbus-monitor y bluetoothctl son falsos; las esperas se acortan a 1 s en la copia.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat awk grep sleep
# gawk admite `\s` y mawk no: en modo POSIX una regex así deja el aviso sin nombre, como en mawk.
if gawk=$(type -P gawk); then falso awk "exec '$gawk' --posix \"\$@\""; fi
anotar notify-send
copiar bt-monitor.sh 'GRACE=10 ' 'GRACE=1 ' 'COALESCE=2 ' 'COALESCE=1 '

falso bluetoothctl "
if [[ \$1 == show ]]; then echo \" Powered: \$(cat '$T/powered')\"; exit; fi
printf '\tName: Sala: Aparato %s\n\tPaired: yes\n\tConnected: no\n' \"\${2##*:}\""
falso dbus-monitor "cat '$T/senales'; sleep 3"

ruta() { echo "path=/org/bluez/hci0/dev_AA_00_00_00_00_$1"; }
conectado() {   # <n> <true|false>
    cat <<FIN
signal time=1.0 sender=:1.5 -> destination=(null destination) serial=7 $(ruta "$1"); interface=org.freedesktop.DBus.Properties; member=PropertiesChanged
   string "org.bluez.Device1"
   array [
      dict entry(
         string "Connected"
         variant             boolean $2
      )
   ]
FIN
}
motivo() {   # <n> <motivo>: la señal Disconnected de BlueZ
    cat <<FIN
signal time=1.0 sender=:1.5 -> destination=(null destination) serial=8 $(ruta "$1"); interface=org.bluez.Device1; member=Disconnected
   string "org.bluez.Reason.$2"
   string "texto libre"
FIN
}
correr() { echo "$1" > "$T/powered"; limpiar_registro; aislado "$COPIA" >/dev/null 2>"$T/err"; registro; }

{
    conectado 01 false; motivo 01 Remote          # pérdida real
    motivo 02 Local;    conectado 02 false        # la pide el usuario (motivo antes)
    conectado 03 false; motivo 03 Local           # ídem, motivo después
    conectado 04 false; conectado 04 true         # microcorte
    echo "method call time=1.0 sender=:1.9 -> destination=org.bluez serial=9 $(ruta 05); interface=org.bluez.Device1; member=Disconnect"
    conectado 05 false                            # donde sí se ve la llamada
    motivo 06 Timeout;  conectado 06 false        # otra pérdida real
} > "$T/senales"
salida=$(correr yes)
perdidos=$(grep 'bluetooth\.perdido' <<< "$salida")
veces "las pérdidas salen en un solo aviso" 1 . "$perdidos"
contiene "agrupado con las dos" '2 dispositivos Bluetooth perdidos .*Aparato 01.*Aparato 06' "$perdidos"
contiene "el nombre sale entero aunque lleve dos puntos" 'Sala: Aparato 01' "$perdidos"
no_contiene "lo desconectado a propósito no avisa" 'Aparato 0[235]' "$perdidos"
no_contiene "un microcorte no es una pérdida" 'Aparato 04' "$perdidos"

conectado 01 false > "$T/senales"
no_contiene "apagar el Bluetooth no avisa" 'bluetooth\.perdido' "$(correr no)"

# Contrato con el paquete: sin estas señales, cada desconexión a propósito volvería a avisar.
contiene "se suscribe al motivo de BlueZ" "interface='org.bluez.Device1',member='Disconnected'" "$(cat "$GUIONES/bt-monitor.sh")"
if [[ -r /usr/lib/bluetooth/bluetoothd ]]; then
    grep -qa 'org\.bluez\.Reason\.Local' /usr/lib/bluetooth/bluetoothd ||
        fallo "este BlueZ ya no publica org.bluez.Reason.Local"
fi
fin
