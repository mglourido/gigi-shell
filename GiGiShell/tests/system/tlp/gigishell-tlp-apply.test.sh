#!/usr/bin/env bash
# gigishell-tlp-apply: cambia /etc/tlp.conf y, si TLP lo rechaza, deja lo anterior.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/tlp
utilidades cat rm cp mv chmod mktemp awk grep flock sleep
ETC=$T/etc
copiar gigishell-tlp-apply.sh '/etc/gigishell/tlp' "$ETC/perfiles" '/etc/tlp.conf' "$ETC/tlp.conf" \
    '/run/gigishell-tlp-perfil' "$ETC/marca" '/run/gigishell-tlp.lock' "$RUN/tlp.lock"
montar() { rm -rf "${ETC:?}"; mkdir -p "$ETC/perfiles"; echo N > "$ETC/perfiles/normal.conf"; echo A > "$ETC/perfiles/ahorro.conf"; anotar tlp; }
correr() { limpiar_registro; SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }
ver() { [[ -e $ETC/$1 ]] && cat "$ETC/$1" || echo -; }
sobras() { ( shopt -s nullglob; set -- "$ETC"/tlp.conf.* "$ETC"/perfiles/active.*; echo $# ); }

montar; echo previo > "$ETC/tlp.conf"
correr ahorro
igual "ahorro" "0 ahorro A ahorro" "$rc $SALIDA $(ver tlp.conf) $(ver perfiles/active)"
contiene "aplica" '^tlp start$' "$(registro)"
correr status
igual "status" ahorro "$SALIDA"
correr sav
igual "sav anota sin tocar la configuración" "sav A" "$(ver marca) $(ver tlp.conf)"
correr auto
igual "auto borra la anotación y usa start" "- tlp start" "$(ver marca) $(registro)"
igual "sin temporales" 0 "$(sobras)"
# Con permiso de lectura, cualquier usuario local podría retener el bloqueo.
igual "el bloqueo solo lo abre su dueño" 600 "$(stat -c %a "$RUN/tlp.lock")"

montar; echo previo > "$ETC/tlp.conf"; falso tlp 'exit 1'
correr ahorro
igual "TLP rechaza: vuelve la anterior" "1 previo - 0" "$rc $(ver tlp.conf) $(ver perfiles/active) $(sobras)"
montar; falso tlp 'exit 1'
correr ahorro
igual "sin configuración previa: no deja la rechazada" "1 -" "$rc $(ver tlp.conf)"

montar; rm "$ETC/perfiles/ahorro.conf"
correr ahorro
igual "perfil sin instalar" "1 -" "$rc $(ver tlp.conf)"
for malo in '' '../normal' 'normal ahorro'; do
    correr $malo
    igual "argumentos no admitidos: «$malo»" 2 "$rc"
done
# El ayudante debe mantener el bloqueo incluso mientras tlp start está en curso.
montar
echo previo > "$ETC/tlp.conf"
falso tlp "
if [[ ! -e '$T/primer-start' ]]; then
    : > '$T/primer-start'
    while [[ ! -e '$T/continuar' ]]; do sleep 0.01; done
fi
"
aislado "$COPIA" ahorro >"$T/primera-salida" &
primero=$!
for ((i = 0; i < 100; i++)); do
    [[ -e "$T/primer-start" ]] && break
    sleep 0.01
done
[[ -e "$T/primer-start" ]] || fallo "el primer ayudante debe llegar a tlp start"
if flock -xn "$RUN/tlp.lock" true; then
    fallo "el bloqueo debe seguir activo durante tlp start"
fi
aislado "$COPIA" normal >"$T/segunda-salida" &
segundo=$!
: > "$T/continuar"
wait "$primero" || fallo "la orden ahorro debe terminar"
wait "$segundo" || fallo "la orden normal debe terminar"
igual "dos órdenes solapadas se aplican completas y en orden"     "ahorro normal N normal" "$(cat "$T/primera-salida") $(cat "$T/segunda-salida") $(ver tlp.conf) $(ver perfiles/active)"

# Lo que la regla sudoers autoriza tiene que ser lo que el helper entiende.
for verbo in $(grep -v '^#' "$RAIZ/system/tlp/sudoers-gigishell-tlp" | grep -o 'gigishell-tlp-apply [a-z]*' | awk '{print $2}'); do
    montar; correr "$verbo"
    igual "verbo autorizado en sudoers: $verbo" 0 "$rc"
done
fin
