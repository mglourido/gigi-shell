#!/usr/bin/env bash
# hypridle.sh: traduce los tiempos de Ajustes a las variables que usa hypridle.conf. Un valor malo
# no puede colarse: 0 dispararía la suspensión al instante. Mismo criterio que normalizarInactividad().
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades jq mkdir mktemp mv sleep cat grep tail
JSON=$CASA/.config/gigishell/inactividad.json
DERIVADO=$CASA/.cache/gigishell/hypridle.conf
anotar hypridle
falso pkill "echo \"pkill \$*\" >> '$REG'; [[ -e '$T/vivo' ]]"
falso pgrep "echo \"pgrep \$*\" >> '$REG'; [[ \$(grep -c ^pgrep '$REG') -le 2 ]]"
correr() { limpiar_registro; aislado "$BASH_REAL" "$GUIONES/hypridle.sh" "$@" >"$T/sal" 2>&1; }
con() { echo "$1" > "$JSON"; correr; cat "$DERIVADO"; }

igual "todo válido" $'$IDLE_DPMS = 300\n$IDLE_LOCK = -1\n$IDLE_SUSPEND = 900\n$IDLE_HIBERNATE = 1\n$IDLE_ANTES_DE_DORMIR = loginctl lock-session' \
    "$(con '{"dpms":{"timeout":300.9,"enabled":true},"lock":{"timeout":660,"enabled":false},"suspend":{"timeout":900,"enabled":true},"hibernate":{"timeout":1,"enabled":true},"bloqueoAlSuspender":true}')"
igual "sin bloqueo al suspender: orden vacía" '$IDLE_ANTES_DE_DORMIR = ' "$(con '{"bloqueoAlSuspender":false}')"
igual "lo que no vale se omite (queda el valor del .conf)" '' \
    "$(con '{"dpms":{"timeout":0,"enabled":true},"lock":{"timeout":"60","enabled":true},"suspend":{"timeout":-5,"enabled":false},"hibernate":{"timeout":60},"bloqueoAlSuspender":"si"}')"
igual "una clave rota no tira las demás" '$IDLE_LOCK = 60' "$(con '{"dpms":7,"lock":{"timeout":60,"enabled":true},"suspend":null}')"
igual "JSON cortado" '' "$(con '{"dpms":{"timeout":')"
igual "JSON que no es objeto" '' "$(con '[1,2]')"
igual "fichero vacío" '' "$(con '')"
con '{"lock":{"timeout":60,"enabled":true}}' >/dev/null
mv "$JSON" "$T/aparte" 2>/dev/null; correr
igual "sin JSON, el derivado viejo no sobrevive" '' "$(cat "$DERIVADO")"

# Cada variable que puede escribir existe, con su valor por defecto, en el .conf que la lee.
for v in IDLE_DPMS IDLE_LOCK IDLE_SUSPEND IDLE_HIBERNATE IDLE_ANTES_DE_DORMIR; do
    grep -q "^\$$v *=" "$RAIZ/hypr/hypridle.conf" || fallo "hypridle.conf no define \$$v"
done
grep -q '^source = \$gigishell_cache/gigishell/hypridle.conf$' "$RAIZ/hypr/hypridle.conf" || fallo "hypridle.conf no lee el derivado XDG"
igual "caché por defecto si XDG no está definido" '$IDLE_LOCK = 60' \
    "$(echo '{"lock":{"timeout":60,"enabled":true}}' > "$JSON"
       aislado XDG_CACHE_HOME= "$BASH_REAL" "$GUIONES/hypridle.sh"
       cat "$DERIVADO")"
echo '{"lock":{"timeout":80,"enabled":true}}' > "$JSON"
aislado XDG_CACHE_HOME="$T/cache personalizada" "$BASH_REAL" "$GUIONES/hypridle.sh"
igual "usa la caché XDG personalizada" '$IDLE_LOCK = 80' "$(cat "$T/cache personalizada/gigishell/hypridle.conf")"
igual "la caché por defecto conserva su contenido" '$IDLE_LOCK = 60' "$(cat "$DERIVADO")"

: > "$T/vivo"; correr --falso
contiene "rearmar: mata el anterior por nombre exacto" '^pkill -x hypridle' "$(registro)"
veces "espera a que suelte el bus" 3 '^pgrep -x hypridle' "$(registro)"
igual "y arranca el nuevo al final, con sus argumentos" "hypridle --falso" "$(tail -n1 "$REG")"
# El daemon recibe la plantilla activa, incluso con espacios en su ruta.
mkdir -p "$T/config de Hyprland" "$T/otro XDG/hypr"
: > "$T/config de Hyprland/hypridle.conf"
: > "$T/otro XDG/hypr/hypridle.conf"
limpiar_registro
aislado XDG_CONFIG_HOME="$T/otro XDG" GIGISHELL_HYPR_DIR="$T/config de Hyprland" \
    "$BASH_REAL" "$GUIONES/hypridle.sh"
igual "usa el directorio de la configuración activa antes de XDG" \
    "hypridle --config $T/config de Hyprland/hypridle.conf" "$(tail -n1 "$REG")"
limpiar_registro
aislado XDG_CONFIG_HOME="$T/otro XDG" "$BASH_REAL" "$GUIONES/hypridle.sh"
igual "sin compositor, busca en XDG" "hypridle --config $T/otro XDG/hypr/hypridle.conf" "$(tail -n1 "$REG")"

fin
