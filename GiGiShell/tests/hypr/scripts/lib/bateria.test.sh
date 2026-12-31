#!/usr/bin/env bash
# lib/bateria.sh: qué entradas de power_supply son del equipo y cómo se suman.
# shellcheck source=../_aislado.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
SUMINISTROS=$T/ps
source "$GUIONES/lib/bateria.sh"

vaciar() { rm -rf "${SUMINISTROS:?}"; mkdir -p "$SUMINISTROS"; }
# fuente NOMBRE ARCHIVO=VALOR…
fuente() {
    local d=$SUMINISTROS/$1 p; shift
    mkdir -p "$d"
    for p in "$@"; do printf '%s\n' "${p#*=}" > "$d/${p%%=*}"; done
}
bat() { local n=$1; shift; fuente "$n" type=Battery "$@"; }

# ── Cuáles cuentan ────────────────────────────────────────────────────────────
elegidas() { buscar_baterias; echo "$? ${BATERIAS[*]##*/}"; }
vaciar
igual "sin power_supply" "1 " "$(elegidas)"
fuente AC type=Mains; bat hidpp_battery_0 scope=Device
igual "la pila del ratón no cuenta" "1 " "$(elegidas)"
bat BAT1 scope=System present=1
igual "no tiene por qué llamarse BAT0" "0 BAT1" "$(elegidas)"
bat BAT0
igual "las dos" "0 BAT0 BAT1" "$(elegidas)"
bat BAT0 present=0
igual "un hueco sin batería se salta" "0 BAT1" "$(elegidas)"

# ── Suma ──────────────────────────────────────────────────────────────────────
leer() { read_battery; get_capacity; echo "$capacity% $status $energy_now/$energy_full $power_now"; }
vaciar
bat BAT0 energy_now=2 energy_full=100 power_now=10 "status=Discharging"
bat BAT1 energy_now=298 energy_full=300 power_now=0 "status=Not charging"
igual "una agotada y la otra llena no es batería baja" "75% Discharging 300/400 10" "$(leer)"
rm -r "$SUMINISTROS/BAT1"
igual "al quitar la extraíble queda la otra" "2% Discharging 2/100 10" "$(leer)"

vaciar
bat BAT0 energy_now=50 energy_full=100 status=Discharging
bat BAT1 charge_now=9 charge_full=10 capacity=90 status=Unknown
bat BAT0 capacity=51
igual "energy_* y charge_* no se suman: media de capacity" "71% Discharging 0/0 0" "$(leer)"
vaciar
bat BAT0 charge_now=10 charge_full=40 current_now=-5; bat BAT1 charge_now=30 charge_full=40 current_now=-5
igual "dos de charge_* sí, y la corriente negativa cuenta" "50% Unknown 40/80 10" "$(leer)"
vaciar; bat BAT0
igual "ilegible es -1, no 0 %" "-1% Unknown 0/0 0" "$(leer)"
read_battery && fallo "sin ningún estado legible devuelve 1"

# ── Estado conjunto, en los dos órdenes ───────────────────────────────────────
conjunto() {   # ESPERADO ESTADO0 ESTADO1
    vaciar; bat BAT0 "status=$2"; bat BAT1 "status=$3"; read_battery; igual "$2 + $3" "$1" "$status"
    vaciar; bat BAT0 "status=$3"; bat BAT1 "status=$2"; read_battery; igual "$3 + $2" "$1" "$status"
}
conjunto Discharging Discharging Unknown
conjunto Discharging Discharging Full
conjunto Discharging Discharging Charging
conjunto Charging Charging "Not charging"
conjunto Charging Charging Full
conjunto Full Full Full
conjunto "Not charging" Full "Not charging"
conjunto "Not charging" Full Unknown
for e in Charging Discharging Full "Not charging" Unknown; do
    vaciar; bat BAT0 "status=$e"; read_battery; igual "una sola: $e tal cual" "$e" "$status"
done
fin
