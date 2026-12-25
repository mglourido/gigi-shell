#!/usr/bin/env bash
# desactivar-ahorro.sh: apaga solo el ahorro forzado y no daña la configuración.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/inicializador
utilidades jq readlink mktemp chmod mv rm cat
copiar desactivar-ahorro.sh
DIR=$CASA/.config/power-save
CONF=$DIR/config.json
mkdir -p "$DIR" "$T/otro"
correr() { aislado "$COPIA" 2>"$T/err"; rc=$?; }

correr
igual "sin configuración: nada y sin error" "0 0" "$rc $(ls -A "$DIR" | wc -l)"

# El fichero puede ser un enlace: se actualiza el destino, con sus permisos.
printf '%s' '{"forcePowerSave":true,"umbral":20,"brilloAnterior":0.8}' > "$T/otro/real.json"
chmod 600 "$T/otro/real.json"
ln -s "$T/otro/real.json" "$CONF"
correr
igual "solo cambia forcePowerSave" '{"brilloAnterior":0.8,"forcePowerSave":false,"umbral":20}' "$(jq -Sc . "$CONF")"
[[ -L "$CONF" ]] || fallo "el enlace sigue siendo un enlace"
igual "conserva los permisos" 600 "$(stat -c %a "$T/otro/real.json")"
igual "sin temporales" "config.json real.json" "$(ls -A "$DIR" "$T/otro" | grep json | xargs)"

rm -f "$CONF"
for contenido in '{"forcePowerSave":tr' '[]' '' '{"forcePowerSave":"true"}'; do
    printf '%s' "$contenido" > "$CONF"
    correr
    igual "no toca «$contenido»" "0 $contenido" "$rc $(cat "$CONF")"
done
fin
