# shellcheck shell=bash
# Cuál es la batería del equipo, para battery-monitor.sh y apagado-preventivo.sh (no se ejecuta:
# se SOURCEA). No siempre se llama BAT0, y Ajustes > Energía enseña el apagado preventivo con
# cualquier batería que vea UPower: un nombre fijo dejaría el ajuste puesto y sin efecto.

# buscar_bateria /sys/class/power_supply → deja en BATTERY la primera batería del equipo, o
# vacío (y devuelve 1) si no hay. La pila de un ratón o un mando (`scope=Device`) no cuenta.
# shellcheck disable=SC2034  # BATTERY lo usa quien sourcea
buscar_bateria() {
    local fuente tipo alcance presente
    BATTERY=""
    for fuente in "$1"/*; do
        tipo="" alcance="" presente=1
        # El 2>/dev/null va delante del <: detrás no tapa el fallo de abrir el fichero.
        IFS= read -r tipo 2>/dev/null < "$fuente/type"
        [[ "$tipo" == Battery ]] || continue
        [[ -r "$fuente/scope" ]] && IFS= read -r alcance < "$fuente/scope"
        [[ -r "$fuente/present" ]] && IFS= read -r presente < "$fuente/present"
        [[ "$alcance" == Device || "$presente" != 1 ]] && continue
        BATTERY=$fuente
        return 0
    done
    return 1
}
