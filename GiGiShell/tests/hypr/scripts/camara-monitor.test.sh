#!/usr/bin/env bash
# camara-monitor.sh: qué nodos vigila y qué JSON deja para el indicador de la barra.
# Los nodos son enlaces a /dev/null (nodos de carácter); no se toca ninguna cámara.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat sed head sort date mkdir mv rm jq grep
anotar notify-send inotifywait
mkdir -p "$T/dev"
for i in 0 1 2; do ln -s /dev/null "$T/dev/video$i"; done
: > "$T/dev/video9"   # un fichero corriente no es un nodo
copiar camara-monitor.sh '/dev/video*' "$T/dev/video*"
cortar_en '# ── Bucle principal'

# video0: captura; video1: metadatos; video2: udev sin la propiedad.
falso udevadm 'case ${!#} in
  *video0) printf "ID_V4L_CAPABILITIES=:capture:\nID_V4L_PRODUCT=Cam \"de\\\\pega\"\n" ;;
  *video1) echo "ID_V4L_CAPABILITIES=:" ;;
esac'
falso fuser "cat '$T/abierta' 2>/dev/null"

ESTADO=$CASA/.config/gigishell/camara-uso.json
driver() { printf 'source %q\n%s\n' "$COPIA" "$1" > "$T/driver.sh"; aislado "$BASH_REAL" "$T/driver.sh" 2>"$T/err"; }

nodos=$(driver 'nodos_captura'); nodos=${nodos//"$T/dev/"/}
igual "vigila captura y lo dudoso, no los metadatos" $'video0\nvideo2' "$nodos"

limpiar_registro
driver "
NODOS=('$T/dev/video0')
echo \"\$\$ \$\$ 999999999\" > '$T/abierta'; comprobar; cat '$ESTADO' > '$T/uso1'
comprobar
rm -f '${T:?}/abierta'; comprobar; cat '$ESTADO' > '$T/libre'
echo \$\$ > '$T/abierta'; comprobar
"
igual "en uso: JSON válido, app sin repetir y PID muerto fuera" 'true/["bash"]/1' \
    "$(jq -r '"\(.enUso)/\(.camaras[0].apps|tojson)/\(.camaras|length)"' "$T/uso1")"
igual "el nombre con comillas y barra llega intacto" 'Cam "de\pega"' "$(jq -r '.camaras[0].nombre' "$T/uso1")"
contiene "desde cuándo" '^[0-9]+$' "$(jq -r .desde "$T/uso1")"
igual "libre" '{"enUso":false,"desde":null,"camaras":[]}' "$(cat "$T/libre")"
veces "avisa solo al encenderse, no en cada apertura" 2 'camara\.en-uso' "$(registro)"

# Sin inotify-tools el indicador queda apagado, no clavado en «te están grabando».
echo '{"enUso":true}' > "$ESTADO"; rm -f "${BIN:?}/inotifywait"
aislado "$BASH_REAL" "$GUIONES/camara-monitor.sh" >/dev/null 2>&1
igual "sin inotifywait" '{"enUso":false,"desde":null,"camaras":[]}' "$(cat "$ESTADO")"
fin
