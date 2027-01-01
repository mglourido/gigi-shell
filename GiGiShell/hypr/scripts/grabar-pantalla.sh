#!/usr/bin/env bash
set -uo pipefail

# Toggle de grabación del monitor activo o de una ventana seleccionada, siempre
# con el audio interno del sistema.
# La primera invocación arranca wf-recorder y espera a que termine; la segunda
# valida su PID y le envía SIGINT para que cierre correctamente el contenedor MP4.

umask 077

directorio_estado="${XDG_RUNTIME_DIR:-/tmp}/gigishell"
archivo_estado="$directorio_estado/grabacion-pantalla.estado"
archivo_bloqueo="$directorio_estado/grabacion-pantalla.lock"
archivo_log="$directorio_estado/grabacion-pantalla.log"

directorio_guion=$(dirname -- "${BASH_SOURCE[0]}")
# shellcheck source=lib/avisos-pantalla.sh
source "$directorio_guion/lib/avisos-pantalla.sh" || exit 1

fallar() {
    avisar_pantalla grabacion.error critical "Grabación de pantalla" "$1"
    printf 'grabar-pantalla: %s\n' "$1" >&2
    exit 1
}

modo="${1:-monitor}"

directorio_de_grabaciones() {
    local directorio_videos
    directorio_videos="$(xdg-user-dir VIDEOS 2>/dev/null || true)"
    if [[ -z "$directorio_videos" || "$directorio_videos" == "$HOME" ]]; then
        directorio_videos="$HOME/Videos"
    fi
    printf '%s\n' "${GIGISHELL_GRABACION_DIRECTORIO:-$directorio_videos/Grabaciones_Pantalla}"
}

if [[ "$modo" == region ]]; then
    # Grabación manual de una región: slurp selecciona el área y wf-recorder
    # recibe directamente la señal de parada.
    # Sin stdin: slurp lee de ahí las zonas ofrecidas y esperaría a que se cerrara.
    geometria=$(slurp </dev/null) || exit 0
    [[ -n "$geometria" ]] || exit 0
    directorio_grabaciones=$(directorio_de_grabaciones)
    mkdir -p -- "$directorio_grabaciones" || fallar "No se pudo crear $directorio_grabaciones."
    exec wf-recorder -g "$geometria" -f "$directorio_grabaciones/$(date +%Y%m%d_%H%M%S).mp4"
fi

mkdir -p "$directorio_estado" || fallar "No se pudo crear el directorio de estado."
exec 9>"$archivo_bloqueo"
flock -x 9 || fallar "No se pudo bloquear el estado de la grabación."

pid_grabador=""
ruta_grabacion=""

grabacion_activa() {
    local argumento=""
    local ruta_encontrada=false

    [[ -r "$archivo_estado" ]] || return 1
    {
        IFS= read -r pid_grabador || true
        IFS= read -r ruta_grabacion || true
    } < "$archivo_estado"

    [[ "$pid_grabador" =~ ^[0-9]+$ ]] || return 1
    [[ -n "$ruta_grabacion" ]] || return 1
    kill -0 "$pid_grabador" 2>/dev/null || return 1
    [[ -r "/proc/$pid_grabador/comm" ]] || return 1
    [[ "$(<"/proc/$pid_grabador/comm")" == "wf-recorder" ]] || return 1
    [[ -r "/proc/$pid_grabador/cmdline" ]] || return 1

    while IFS= read -r -d '' argumento; do
        if [[ "$argumento" == "$ruta_grabacion" ]]; then
            ruta_encontrada=true
            break
        fi
    done < "/proc/$pid_grabador/cmdline"

    [[ "$ruta_encontrada" == true ]]
}

if grabacion_activa; then
    kill -INT "$pid_grabador" 2>/dev/null \
        || fallar "No se pudo detener la grabación activa."
    flock -u 9
    exit 0
fi

# El estado puede quedar obsoleto tras un cierre forzado. Solo se borra después
# de comprobar que no señala a nuestro wf-recorder y a su fichero exacto.
rm -f "$archivo_estado"

command -v wf-recorder >/dev/null 2>&1 || fallar "Falta wf-recorder."
command -v hyprctl >/dev/null 2>&1 || fallar "Falta hyprctl."
command -v jq >/dev/null 2>&1 || fallar "Falta jq."
command -v pactl >/dev/null 2>&1 || fallar "Falta pactl."

# shellcheck source=lib/grabar-pantalla-fuentes.sh
source "$directorio_guion/lib/grabar-pantalla-fuentes.sh" || exit 1
objetivo=$(seleccionar_video "$modo") || {
    [[ $? == 2 ]] && exit 0
    fallar "$objetivo"
}
if [[ "$modo" == ventana ]]; then
    argumentos_captura=(-g "$objetivo")
    prefijo_archivo=grabacion_ventana
else
    argumentos_captura=(-o "$objetivo")
    prefijo_archivo=grabacion
fi
fuente_audio=$(seleccionar_audio_interno) || fallar "$fuente_audio"

directorio_grabaciones=$(directorio_de_grabaciones)
mkdir -p -- "$directorio_grabaciones" \
    || fallar "No se pudo crear $directorio_grabaciones."

ruta_grabacion="$directorio_grabaciones/${prefijo_archivo}_$(date +%Y%m%d_%H%M%S).mp4"
: > "$archivo_log"

# shellcheck source=lib/grabar-pantalla-codecs.sh
source "$directorio_guion/lib/grabar-pantalla-codecs.sh" || exit 1
seleccionar_codecs

iniciar_grabador() {
    local codec="$1"
    local -a argumentos_codec=()

    [[ -n "$codec" ]] && argumentos_codec=(-c "$codec")
    [[ "$codec" == *_vaapi ]] && argumentos_codec+=(-d "$nodo_vaapi")

    wf-recorder \
        "${argumentos_captura[@]}" \
        "${argumentos_codec[@]}" \
        --audio="$fuente_audio" \
        -f "$ruta_grabacion" \
        >"$archivo_log" 2>&1 &
    pid_grabador=$!

    printf '%s\n%s\n' "$pid_grabador" "$ruta_grabacion" > "$archivo_estado"

    # Una pausa corta permite detectar fallos inmediatos de salida, audio o codec
    # sin anunciar una grabación que realmente no llegó a empezar. Es además la
    # ventana en la que se decide el respaldo: un NVENC que no inicializa muere
    # aquí, al abrir el dispositivo, no a mitad de la grabación. 0,25 s bastaba
    # para un fallo de audio o de fichero; abrir el codificador de la GPU es más
    # lento, y quedarse corto haría fallar la grabación en vez de degradarla.
    sleep 0.5
    if kill -0 "$pid_grabador" 2>/dev/null; then
        return 0
    fi

    wait "$pid_grabador" 2>/dev/null || true
    rm -f "$archivo_estado"
    pid_grabador=""
    return 1
}

for codec_grabacion in "${codecs_grabacion[@]}"; do
    iniciar_grabador "$codec_grabacion" && break

    detalle="$(tail -n 1 "$archivo_log" 2>/dev/null)"
    # Pasar al siguiente codec no es un error para el usuario: la grabación va a
    # ocurrir igual. Queda en el log de la sesión, no en una notificación.
    [[ -n "$codec_grabacion" ]] && printf \
        'grabar-pantalla: %s no disponible%s; se prueba el siguiente codec\n' \
        "$codec_grabacion" "${detalle:+: $detalle}" >&2
done

[[ -n "$pid_grabador" ]] \
    || fallar "No se pudo iniciar la grabación${detalle:+: $detalle}"

flock -u 9

# Si el wrapper recibe una señal, pide también un cierre limpio del grabador.
trap 'kill -INT "$pid_grabador" 2>/dev/null || true' INT TERM HUP

estado_salida=0
wait "$pid_grabador" || estado_salida=$?
trap - INT TERM HUP

flock -x 9 || true
pid_estado=""
if [[ -r "$archivo_estado" ]]; then
    IFS= read -r pid_estado < "$archivo_estado" || true
fi
if [[ "$pid_estado" == "$pid_grabador" ]]; then
    rm -f "$archivo_estado"
fi
flock -u 9 || true

if [[ -s "$ruta_grabacion" ]]; then
    avisar_archivo_pantalla grabacion.guardada "Grabación guardada" "$ruta_grabacion"
    exit 0
fi

detalle="$(tail -n 1 "$archivo_log" 2>/dev/null)"
fallar "La grabación terminó sin generar vídeo${detalle:+: $detalle} (código $estado_salida)."
