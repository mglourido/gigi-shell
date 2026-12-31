# shellcheck shell=bash

# Se elige el códec una vez al inicio. En batería se prioriza VA-API en la GPU
# primaria para evitar despertar la NVIDIA. El último intento usa software.
SUMINISTROS=/sys/class/power_supply
# shellcheck source=lib/bateria.sh
source "$HOME/.config/hypr/scripts/lib/bateria.sh" 2>/dev/null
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

# Detecta el nodo al iniciar y deja preparada la lista para wf-recorder.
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
