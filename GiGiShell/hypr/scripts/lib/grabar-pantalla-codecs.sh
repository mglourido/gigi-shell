# shellcheck shell=bash

# Se elige el códec una vez al inicio. Primero por hardware: con el libx264 por defecto,
# grabar un monitor costaba ~175 % de CPU y dejaba la sesión a tirones. En batería se
# prioriza VA-API en la GPU primaria para no despertar la NVIDIA. El último intento (""),
# el de wf-recorder por defecto, usa software. Ver docs/hyprland-modulos/utilidades/grabar-pantalla.md.
SUMINISTROS=/sys/class/power_supply
# shellcheck source=lib/bateria.sh
source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/bateria.sh" 2>/dev/null
en_bateria() {
    local fuente tipo conectada
    buscar_baterias || return 1
    for fuente in "$SUMINISTROS"/*; do
        IFS= read -r tipo < "$fuente/type" 2>/dev/null || continue
        [[ "$tipo" == Mains || "$tipo" == USB* ]] || continue
        IFS= read -r conectada < "$fuente/online" 2>/dev/null || continue
        [[ "$conectada" == 1 ]] && return 1
    done
    return 0
}

# El nodo VA-API no se fija a renderD128: la numeración de /dev/dri cambia entre arranques.
# Deja preparada la lista para wf-recorder.
seleccionar_codecs() {
    local nodo fabricante primaria
    nodo_vaapi=""
    for nodo in /sys/class/drm/renderD*; do
        IFS= read -r fabricante < "$nodo/device/vendor" 2>/dev/null || continue
        [[ "$fabricante" == 0x10de ]] && continue
        primaria=0
        IFS= read -r primaria < "$nodo/device/boot_vga" 2>/dev/null
        if [[ -z "$nodo_vaapi" || "$primaria" == 1 ]]; then
            nodo_vaapi="/dev/dri/${nodo##*/}"
            [[ "$primaria" == 1 ]] && break
        fi
    done

    if en_bateria && [[ -n "$nodo_vaapi" ]]; then
        codecs_grabacion=(h264_vaapi h264_nvenc "")
    else
        codecs_grabacion=(h264_nvenc)
        [[ -n "$nodo_vaapi" ]] && codecs_grabacion+=(h264_vaapi)
        codecs_grabacion+=("")
    fi
}
