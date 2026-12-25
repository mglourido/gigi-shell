#!/usr/bin/env bash
# esperar-arranque.sh: sale en cuanto systemd terminó y hay ruta, nunca antes del mínimo ni después
# del máximo. Si saliera antes, el chequeo de arranque avisaría en un equipo sano.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat grep rm
falso sleep "echo \"sleep \$1\" >> '$REG'"
# estado: una palabra por consulta; agotadas, se repite la última.
falso systemctl "mapfile -t e < '$T/estado'; echo \"\${e[0]}\"
(( \${#e[@]} > 1 )) && printf '%s\n' \"\${e[@]:1}\" > '$T/estado'
[[ \${e[0]} == running ]]"
falso ip "[[ -e '$T/ruta' ]] && echo 'default via 192.0.2.1 dev enp0falso'; :"
esperas() {   # «estados» args…
    limpiar_registro
    # shellcheck disable=SC2086
    printf '%s\n' $1 > "$T/estado"; shift
    aislado "$BASH_REAL" "$GUIONES/esperar-arranque.sh" "$@"; local rc=$?
    local _ min
    read -r _ min < "$REG"
    echo "rc=$rc min=$min medios=$(grep -c '^sleep 0.5' "$REG")"
}
: > "$T/ruta"
igual "listo: solo el mínimo" "rc=0 min=3 medios=0" "$(esperas running 3 8)"
igual "degraded también es «arranque terminado»" "rc=0 min=3 medios=0" "$(esperas degraded 3 8)"
igual "espera a que systemd termine" "rc=0 min=3 medios=2" "$(esperas 'initializing starting running' 3 8)"
igual "sin terminar: sale al llegar al máximo" "rc=0 min=3 medios=10" "$(esperas starting 3 8)"
rm -f "${T:?}/ruta"
igual "sin red: máximo y rc 0" "rc=0 min=3 medios=10" "$(esperas running 3 8)"
igual "máximo por debajo del mínimo: no se cuelga" "rc=0 min=5 medios=0" "$(esperas starting 5 2)"
igual "sin argumentos: 3 y 8" "rc=0 min=3 medios=10" "$(esperas starting)"
fin
