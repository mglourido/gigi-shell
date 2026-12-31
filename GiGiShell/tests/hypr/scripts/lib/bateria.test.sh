#!/usr/bin/env bash
# lib/bateria.sh: qué entrada de power_supply es la batería del equipo.
# shellcheck source=../_aislado.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
source "$GUIONES/lib/bateria.sh"

PS=$T/ps
# fuente NOMBRE TIPO [ALCANCE] [PRESENTE]
fuente() {
    mkdir -p "$PS/$1"; echo "$2" > "$PS/$1/type"
    [[ -z "${3:-}" ]] || echo "$3" > "$PS/$1/scope"
    [[ -z "${4:-}" ]] || echo "$4" > "$PS/$1/present"
}
elegida() { rm -rf "${PS:?}"; mkdir -p "$PS"; "$@"; buscar_bateria "$PS"; echo "$? ${BATTERY##*/}"; }

sobremesa() { fuente AC Mains; fuente hidpp_battery_0 Battery Device; }
otro_nombre() { sobremesa; fuente BAT1 Battery System 1; }
dos() { fuente BAT0 Battery; fuente BAT1 Battery; }
hueco() { fuente BAT0 Battery "" 0; fuente BAT1 Battery; }

igual "sin batería del equipo (la del ratón no cuenta)" "1 " "$(elegida sobremesa)"
igual "la batería no tiene por qué llamarse BAT0" "0 BAT1" "$(elegida otro_nombre)"
igual "con dos, la primera" "0 BAT0" "$(elegida dos)"
igual "un hueco sin batería se salta" "0 BAT1" "$(elegida hueco)"
igual "sin power_supply" "1 " "$(elegida true)"
fin
