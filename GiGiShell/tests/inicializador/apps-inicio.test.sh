#!/usr/bin/env bash
# apps-inicio.sh: qué apps lanza, con qué reglas, una vez por sesión, y sus reservas.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/inicializador
utilidades jq sed base64 mkdir cat
anotar sleep setsid
copiar apps-inicio.sh
LISTA=$CASA/.config/gigishell/apps-inicio.json
# `hyprctl` responde por stdout y sale 0 también cuando rechaza el dispatch.
responde() { falso hyprctl "printf 'hyprctl %s\n' \"\$*\" >> '$REG'; echo '$1'"; }
correr() { limpiar_registro; aislado HYPRLAND_INSTANCE_SIGNATURE="${FIRMA:-s1}" "$COPIA" "$@" 2>"$T/err"; }
olvidar() { rm -rf "${RUN:?}"/*; }
lanzadas() { grep -c '^hyprctl dispatch' "$REG"; }
responde ok

cat > "$LISTA" <<'FIN'
{"apps":[
 {"id":"a","comando":"uno","escritorio":3,"silencioso":true},
 {"id":"b","comando":"dos","activo":false},
 {"id":"v","comando":""},
 {"id":"c","comando":"tres","escritorio":2},
 {"id":"d","comando":"cuatro","silencioso":true}
]}
FIN
correr
igual "orden, reglas, inactivas y vacías" \
"hyprctl dispatch hl.dsp.exec_cmd('uno', {workspace='3 silent'})
sleep 2
hyprctl dispatch hl.dsp.exec_cmd('tres', {workspace='2'})
sleep 2
hyprctl dispatch hl.dsp.exec_cmd('cuatro')" "$(registro)"

correr
igual "una recarga de la misma sesión no repite" "" "$(registro)"
correr --forzar
igual "--forzar sí" 3 "$(lanzadas)"
FIRMA=s2 correr
igual "otra sesión del compositor vuelve a lanzar" 3 "$(lanzadas)"

olvidar; correr --probar b
igual "--probar lanza solo esa, aunque esté inactiva" "hyprctl dispatch hl.dsp.exec_cmd('dos')" "$(registro)"
correr
igual "--probar no gasta el arranque de la sesión" 3 "$(lanzadas)"

olvidar
for roto in '{"apps":[' '[1]' '{"apps":"x"}'; do
    printf '%s' "$roto" > "$LISTA"
    correr
    igual "lista rota ($roto): no lanza nada" "" "$(registro)"
done
printf '%s' '{"apps":[{"comando":"uno"}]}' > "$LISTA"
correr
igual "arreglada la lista, se lanza (la rota no marcó la sesión)" 1 "$(lanzadas)"

olvidar; responde 'error: invalid dispatcher'; correr
# `setsid` va en segundo plano: puede anotarse después de que el script haya salido.
for _ in $(seq 100); do [[ $(registro) == *setsid* ]] && break; sleep 0.02; done
igual "dispatch rechazado: Lua, sintaxis antigua y al final sh" \
"hyprctl dispatch hl.dsp.exec_cmd('uno')
hyprctl dispatch exec uno
setsid sh -c uno" "$(registro)"

# El comando viaja dentro de un literal de Lua: comillas y barras no pueden romperlo.
responde ok; olvidar
orden='sh -c "echo '\''a b'\''" \n $HOME ]]'
jq -n --arg c "$orden" '{apps:[{comando:$c}]}' > "$LISTA"
correr
if command -v lua >/dev/null; then
    llamada=$(registro); llamada=${llamada#hyprctl dispatch }
    igual "el literal Lua devuelve el comando intacto" "$orden" \
        "$(printf 'hl={dsp={exec_cmd=function(c) io.write(c) end}}\n%s' "$llamada" | lua -)"
fi
fin
