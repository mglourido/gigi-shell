# shellcheck shell=bash

# Devuelve la selección o el mensaje de error por stdout. Slurp cancelado devuelve 2.
seleccionar_video() {
    local modo="$1" monitor workspaces_visibles geometrias_ventanas geometria_ventana
    case "$modo" in
        monitor)
            monitor="$(hyprctl monitors -j 2>/dev/null \
                | jq -r 'first(.[] | select(.focused == true) | .name) // empty' 2>/dev/null)"
            [[ -n "$monitor" ]] || { echo "No se pudo determinar el monitor activo."; return 1; }
            printf '%s\n' "$monitor"
            ;;
        ventana)
            command -v slurp >/dev/null 2>&1 || { echo "Falta slurp."; return 1; }

            workspaces_visibles="$(hyprctl monitors -j 2>/dev/null \
                | jq -c '[.[].activeWorkspace.id]' 2>/dev/null)"
            [[ -n "$workspaces_visibles" && "$workspaces_visibles" != "[]" ]] \
                || { echo "No se pudieron determinar los workspaces visibles."; return 1; }

            geometrias_ventanas="$(hyprctl clients -j 2>/dev/null \
                | jq -r --argjson visibles "$workspaces_visibles" '.[]
                    | .workspace.id as $workspace
                    | select($visibles | index($workspace))
                    | select(.mapped == true and .hidden == false)
                    | select(.size[0] > 0 and .size[1] > 0)
                    | "\(.at[0]),\(.at[1]) \(.size[0])x\(.size[1])"' 2>/dev/null)"
            [[ -n "$geometrias_ventanas" ]] \
                || { echo "No hay ventanas seleccionables en los workspaces visibles."; return 1; }

            geometria_ventana="$(printf '%s\n' "$geometrias_ventanas" \
                | slurp -r -f '%x,%y %wx%h')" || {
                # Escape cancela la selección; no es un error ni debe notificar.
                return 2
            }

            [[ -n "$geometria_ventana" ]] || return 2
            printf '%s\n' "$geometria_ventana"
            ;;
        *)
            echo "Modo desconocido: $modo. Usa monitor o ventana."
            return 1
            ;;
    esac
}

seleccionar_audio_interno() {
    local salida_audio fuente_audio
    salida_audio="$(pactl get-default-sink 2>/dev/null)"
    [[ -n "$salida_audio" ]] || { echo "No se pudo determinar la salida de audio."; return 1; }
    fuente_audio="${salida_audio}.monitor"

    if ! pactl list short sources 2>/dev/null \
        | awk '{ print $2 }' \
        | grep -Fxq "$fuente_audio"; then
        echo "No se encontró la fuente de audio interno $fuente_audio."
        return 1
    fi
    printf '%s\n' "$fuente_audio"
}
