#!/usr/bin/env bash
# battery-monitor.sh: porcentaje desde sysfs, avisos latcheados y disparo del apagado preventivo.
# No se arranca el bucle de eventos: se llama a check_battery sobre una batería falsa.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat jq rm sed grep
anotar notify-send setsid

BAT=$T/ps/BAT0
mkdir -p "$BAT"; echo Battery > "$BAT/type"
copiar battery-monitor.sh 'SUMINISTROS=/sys/class/power_supply' "SUMINISTROS=$T/ps"
cortar_en 'command -v udevadm >/dev/null 2>&1 || poll_loop'

cat > "$T/comun.sh" <<FIN
# bateria ARCHIVO=VALOR…  (de cero)    poner ARCHIVO=VALOR…  (cambia)
bateria() { rm -f '${BAT:?}'/*; poner type=Battery "\$@"; }
poner() { local p; for p in "\$@"; do printf '%s\n' "\${p#*=}" > '$BAT'/"\${p%%=*}"; done; }
apunta() { echo "\$*" >> '$REG'; }
paso() { apunta "== \$1"; }
source '$COPIA'
FIN

escenario() {   # el cuerpo del driver llega por stdin
    rm -f "${RUN:?}"/*; limpiar_registro
    { echo "source '$T/comun.sh'"; cat; } > "$T/driver.sh"
    aislado "$BASH_REAL" "$T/driver.sh" 2>"$T/err" </dev/null || fallo "el driver sale con error" "$(cat "$T/err")"
}
tramo() { registro | sed -n "/^== $1\$/,/^== /p"; }

# ── Porcentaje: al más cercano, como AGS; y sin energy_* ──────────────────────
escenario <<'FIN'
bateria energy_now=145 energy_full=1000 status=Discharging; read_battery; get_capacity; apunta "cap $capacity"
bateria energy_now=144 energy_full=1000 status=Discharging; read_battery; get_capacity; apunta "cap $capacity"
bateria charge_now=2000 charge_full=4000 current_now=1000 status=Discharging capacity=50
read_battery; get_capacity; get_time_label Discharging; apunta "carga $capacity $time_label"
bateria capacity=73 status=Discharging; read_battery; get_capacity; apunta "solo-capacity $capacity"
bateria charge_now=2000 charge_full=4000 current_now=-1000 status=Discharging
read_battery; get_time_label Discharging; apunta "negativa $time_label"
FIN
igual "14,5 % redondea a 15 y 14,4 a 14" $'cap 15\ncap 14' "$(registro | grep '^cap ')"
contiene "batería que solo publica charge_*" '^carga 50 2h 0min$' "$(registro)"
contiene "solo capacity" '^solo-capacity 73$' "$(registro)"
contiene "current_now negativa no da un tiempo negativo" '^negativa 2h 0min$' "$(registro)"

# Una batería sin energy_* no es una batería al 0 %: ni alarma ni apagado.
escenario <<'FIN'
bateria charge_now=3200 charge_full=4000 current_now=500 status=Discharging capacity=80
check_battery
FIN
no_contiene "charge_* al 80 %: sin apagado preventivo" 'setsid' "$(registro)"
no_contiene "charge_* al 80 %: sin avisos de batería baja" 'bateria\.baja' "$(registro)"

# Una lectura fallida tampoco: sin porcentaje no se decide nada.
escenario <<'FIN'
bateria status=Discharging
check_battery
FIN
igual "batería ilegible: silencio" "" "$(registro)"

# ── Avisos: transiciones, latcheo y rearme ───────────────────────────────────
escenario <<'FIN'
bateria energy_now=50 energy_full=100 power_now=10 status=Discharging
paso arranque; check_battery
poner energy_now=14; paso ahorro; check_battery
paso repetido; check_battery
poner energy_now=10; paso diez; check_battery
paso diez-otra-vez; check_battery
poner status=Charging; paso cargador; check_battery
paso cargando-otra-vez; check_battery
poner energy_now=100; paso llena; check_battery
poner status=Full; paso full; check_battery
poner status=Discharging energy_now=10; paso desenchufado; check_battery
paso fin
FIN
igual "arrancar descargando no anuncia «cargador desconectado»" "== arranque" "$(tramo arranque | sed '$d')"
veces "modo ahorro al cruzar el umbral" 1 'bateria\.modo-ahorro' "$(tramo ahorro)"
veces "no se repite sin cambios" 0 'notify-send' "$(tramo repetido)"
veces "aviso al llegar al 10 %" 1 'bateria\.baja' "$(tramo diez)"
veces "el 10 % no se repite" 0 'notify-send' "$(tramo diez-otra-vez)"
veces "al enchufar avisa de carga" 1 'bateria\.cargando' "$(tramo cargador)"
no_contiene "cargando no hay avisos de batería baja ni ahorro" 'bateria\.(baja|modo-ahorro)' "$(tramo cargador)$(tramo cargando-otra-vez)"
veces "Charging al 100 % es carga completada" 1 'bateria\.completa' "$(tramo llena)"
veces "Full después no la repite" 0 'notify-send' "$(tramo full)"
veces "desenchufar rearma el aviso del 10 %" 1 'bateria\.baja' "$(tramo desenchufado)"

# ── Apagado preventivo ────────────────────────────────────────────────────────
escenario <<'FIN'
bateria energy_now=4 energy_full=100 power_now=1 status=Discharging
paso cuatro; check_battery
poner energy_now=3; paso tres; check_battery
paso otra-vez; check_battery
poner status=Charging; check_battery
poner status=Discharging; paso rearmado; check_battery
paso fin
FIN
no_contiene "al 4 % aún no (3 % de fábrica)" 'setsid' "$(tramo cuatro)"
contiene "al 3 % lanza el apagado" 'setsid -f .*/apagado-preventivo\.sh 3 apagar' "$(tramo tres)"
no_contiene "cancelado o en marcha, no se relanza" 'setsid' "$(tramo otra-vez)"
contiene "cargar rearma el disparo" 'setsid' "$(tramo rearmado)"

# El interruptor de los avisos no desactiva el apagado; el del apagado, sí.
PREFS=$CASA/.config/gigishell/preferences.json
al_dos() {
    printf '%s' "$1" > "$PREFS"
    escenario <<'FIN'
bateria energy_now=2 energy_full=100 power_now=1 status=Discharging
check_battery
FIN
}
al_dos '{"batteryMonitor":false,"apagadoPreventivoPct":5,"apagadoPreventivoAccion":"hibernar"}'
no_contiene "avisos apagados: ninguna notificación" 'notify-send' "$(registro)"
contiene "avisos apagados: se apaga igual, con la acción elegida" 'setsid .* 2 hibernar' "$(registro)"
al_dos '{"apagadoPreventivo":false}'
no_contiene "apagado preventivo desactivado" 'setsid' "$(registro)"
al_dos '{roto'
contiene "JSON roto: protege con los valores de fábrica" 'setsid .* 2 apagar' "$(registro)"

# Dos baterías: la primera agotada no apaga el equipo si a la otra le queda carga.
mkdir -p "$T/ps/BAT1"
otra() { printf '%s\n' Battery > "$T/ps/BAT1/type"; echo "$1" > "$T/ps/BAT1/energy_now"; echo 100 > "$T/ps/BAT1/energy_full"; echo Unknown > "$T/ps/BAT1/status"; }
otra 90; al_dos '{}'
igual "una al 2 % y otra al 90 %: ni avisos ni apagado" "" "$(registro)"
otra 2; al_dos '{}'
contiene "las dos al 2 %: se apaga" 'setsid .* 2 apagar' "$(registro)"
fin
