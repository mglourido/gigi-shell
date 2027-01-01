#!/usr/bin/env bash
# Las rutas de servicio que comparten Ajustes y el instalador.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
command -v jq >/dev/null || { echo "OMITIDO: falta jq"; exit 0; }
HOME="$T/hogar"
export XDG_CONFIG_HOME="$T/mi config"
source "$RAIZ/bin/config-xdg.sh"
source "$RAIZ/bin/rutas-guardadas.sh"
json="$XDG_CONFIG_HOME/gigishell/rutas-servicios.json"

igual "sin fichero se detecta" "" "$(ruta_guardada_servicio sddm)"
rara="/opt/año's \"x\" \$HOME"
guardar_ruta_servicio udev /opt/u && guardar_ruta_servicio sddm "$rara" || fallo "guarda"
igual "una ruta con espacios y comillas vuelve intacta" "$rara" "$(ruta_guardada_servicio sddm)"
igual "y conserva las demás" /opt/u "$(ruta_guardada_servicio udev)"
guardar_ruta_servicio sddm "" || fallo "borra"
igual "vacío borra solo esa" '{"udev":"/opt/u"}' "$(jq -c . "$json")"

for valor in '"rel"' 3 null '"/a\nb"'; do
    printf '{"sddm":%s}' "$valor" > "$json"
    igual "ignora $valor" "" "$(ruta_guardada_servicio sddm)"
done
printf '{"sddm":"/a/b//"}' > "$json"
igual "quita la barra final" /a/b "$(ruta_guardada_servicio sddm)"

for roto in '{' '[]'; do
    printf '%s' "$roto" > "$json"
    igual "ilegible: se detecta" "" "$(ruta_guardada_servicio sddm)"
    ruta_guardada_servicio sddm || fallo "leer no falla"
    if guardar_ruta_servicio sddm /a 2>/dev/null; then fallo "no pisa un JSON ilegible"; fi
    igual "y lo deja como estaba" "$roto" "$(< "$json")"
done

XDG_CONFIG_HOME=
guardar_ruta_servicio sddm /a
igual "con XDG_CONFIG_HOME vacío usa la carpeta por defecto" /a "$(jq -r .sddm "$HOME/.config/gigishell/rutas-servicios.json")"
fin
