# shellcheck shell=bash
# Lectura de la batería del equipo: la única para los scripts de shell (no se ejecuta: se
# SOURCEA). Quien sourcea define antes SUMINISTROS=/sys/class/power_supply. Repiten el criterio,
# porque no pueden usarlo: install.sh (corre antes de clonar el repo), potenciaBateria.ts y eventd
# (descargas.rs).
#
# No hay caché propia a propósito: el driver ACPI ya guarda cada lectura un segundo
# (`battery.cache_time`) y UPower es la caché de AGS; un proceso más solo sumaría consumo.
#
# No siempre se llama BAT0, y Ajustes > Energía enseña el apagado preventivo con cualquier
# batería que vea UPower: un nombre fijo dejaría el ajuste puesto y sin efecto. Con dos se SUMAN,
# como hace UPower: mirando solo una, el equipo se apagaría al agotarse esa con la otra llena.
#
# Todo son builtins, sin forks: battery-monitor lo llama en cada comprobación.
# shellcheck disable=SC2034  # los globales los usa quien sourcea

# Deja en BATERIAS las rutas de las baterías del equipo; devuelve 1 si no hay. La pila de un
# ratón o un mando (`scope=Device`) no cuenta, ni un hueco sin batería (`present=0`).
buscar_baterias() {
    local fuente tipo alcance presente
    BATERIAS=()
    for fuente in "$SUMINISTROS"/*; do
        tipo="" alcance="" presente=1
        # El 2>/dev/null va delante del <: detrás no tapa el fallo de abrir el fichero.
        IFS= read -r tipo 2>/dev/null < "$fuente/type"
        [[ "$tipo" == Battery ]] || continue
        [[ -r "$fuente/scope" ]] && IFS= read -r alcance < "$fuente/scope"
        [[ -r "$fuente/present" ]] && IFS= read -r presente < "$fuente/present"
        [[ "$alcance" == Device || "$presente" != 1 ]] || BATERIAS+=("$fuente")
    done
    (( ${#BATERIAS[@]} ))
}

# Deja en energy_now, energy_full, power_now y status el conjunto de las baterías. Se buscan en
# cada lectura porque la extraíble se puede quitar o poner en marcha. Devuelve 1 (y
# status=Unknown) si no se pudo leer ningún estado.
#
# energy_* (µWh, µW) o, en las baterías que solo publican carga, charge_* (µAh, µA): los
# cocientes salen igual con cualquiera de las dos familias, pero entre sí no se pueden sumar.
read_battery() {
    local bat unidad flujo ahora llena flujo_ahora estado familia="" sumables=true
    energy_now=0 energy_full=0 power_now=0 status=""
    buscar_baterias
    for bat in "${BATERIAS[@]}"; do
        unidad=energy flujo=power_now
        [[ -e "$bat/energy_now" ]] || { unidad=charge; flujo=current_now; }
        ahora="" llena="" flujo_ahora="" estado=""
        read -r ahora 2>/dev/null < "$bat/${unidad}_now"
        read -r llena 2>/dev/null < "$bat/${unidad}_full"
        read -r flujo_ahora 2>/dev/null < "$bat/$flujo"
        read -r estado 2>/dev/null < "$bat/status"

        [[ -n "$ahora" && -n "$llena" && "${familia:-$unidad}" == "$unidad" ]] || sumables=false
        familia=$unidad
        (( energy_now += ${ahora:-0}, energy_full += ${llena:-0} ))
        flujo_ahora=${flujo_ahora:-0}
        (( power_now += ${flujo_ahora#-} ))   # hay drivers que la dan negativa al descargar

        # Basta una descargando: la otra está en reposo («Not charging», «Unknown») mientras le
        # llega el turno, y no por eso hay un cargador puesto. «Full», solo si lo están todas.
        case "$estado" in
            "") ;;
            Discharging) status=Discharging ;;
            Charging) [[ "$status" == Discharging ]] || status=Charging ;;
            *) case "$status" in
                   ""|"$estado") status=$estado ;;
                   Discharging|Charging) ;;
                   *) status="Not charging" ;;
               esac ;;
        esac
    done
    # Sin todas las cifras en la misma unidad no hay cociente: decide `capacity` (get_capacity).
    [[ "$sumables" == true ]] || { energy_now=0; energy_full=0; }
    [[ -n "$status" ]] || { status=Unknown; return 1; }
}

# Porcentaje en el global $capacity, con lo que dejó read_battery. Redondeado AL MÁS CERCANO,
# igual que AGS (`Math.round(percentage * 100)` en powerState.ts y Bateria.tsx): con techo, el
# icono pasaba a «baja» hasta medio punto antes que el aviso y el apagado preventivo.
# -1 = ilegible. No es un 0 %: con un 0 inventado saltaría el apagado preventivo.
get_capacity() {
    if (( energy_full > 0 )); then
        capacity=$(( (energy_now * 100 + energy_full / 2) / energy_full ))
        return
    fi
    # Media sin ponderar: no se sabe cuánto cabe en cada una.
    local bat pct suma=0 leidas=0
    for bat in "${BATERIAS[@]}"; do
        pct=""
        read -r pct 2>/dev/null < "$bat/capacity"
        [[ -n "$pct" ]] && (( suma += pct, leidas += 1 ))
    done
    capacity=-1
    (( leidas )) && capacity=$(( (suma + leidas / 2) / leidas ))
}
