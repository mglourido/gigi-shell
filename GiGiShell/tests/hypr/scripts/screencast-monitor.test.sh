#!/usr/bin/env bash
# screencast-monitor.sh: qué cuenta como «están capturando la pantalla», el JSON que lee la barra y
# que PipeWire caído no convierta la resuscripción en un bucle sin freno.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades jq awk grep date mv rm mkdir cat dirname sleep bash stat
SALIDA=$CASA/.config/gigishell/screencast.json
PREFS=$CASA/.config/gigishell/preferences.json
anotar pkill
falso pw-dump "[[ -r '$T/dump' ]] && cat '$T/dump'"
# Los candidatos pueden contener coincidencias por argumentos. Usar cmdline NUL como /proc.
falso pgrep "while read -r pid argv; do grep -Eq -- \"\$2\" <<< \"\$argv\" && echo \"\$pid\"; done < '$T/procesos'; :"
: > "$T/procesos"
copiar screencast-monitor.sh
mkdir -p "$T/guion/lib"
ln -s "$GUIONES/lib/screencast-estado.sh" "$GUIONES/lib/screencast-pipewire.sh" "$T/guion/lib/"
sed "s@/proc/\$pid/cmdline@$T/proc/\$pid/cmdline@" "$GUIONES/lib/screencast-procesos.sh" > "$T/guion/lib/screencast-procesos.sh"
cortar_en '# ── Coordinador'
# Las funciones del monitor, sin su bucle.
con() { aislado "$BASH_REAL" -c 'source "$1"; programa=$2; shift 2; eval "$programa"' x "$COPIA" "$@" 2>&1; }
portal() { printf '%s' "$1" > "$T/dump"; con fuentes_portal; }

# ── Portal ────────────────────────────────────────────────────────────────────
nodo() {   # id clase nombre estado [app]
    printf '{"type":"PipeWire:Interface:Node","info":{"state":"%s","props":{"object.id":%s,"media.class":"%s","node.name":"%s","application.name":"%s"}}}' "$4" "$1" "$2" "$3" "${5:-}"
}
enlace() { printf '{"type":"PipeWire:Interface:Link","info":{"state":"%s","props":{"link.output.node":%s,"link.input.node":%s}}}' "$3" "$1" "$2"; }
P=xdg-desktop-portal-hyprland
igual "un nodo parado y huérfano no es compartir" "" "$(portal "[$(nodo 40 Video/Source $P idle)]")"
igual "en marcha sin consumidor conocido" $'share\tPantalla' "$(portal "[$(nodo 40 Video/Source $P running)]")"
igual "la webcam no cuenta" "" "$(portal "[$(nodo 41 Video/Source v4l2_input.falsa running),$(nodo 42 Video/Source libcamera_falsa running)]")"
igual "con enlace activo, quien mira (application.name vacío)" $'share\tDiscord' \
    "$(portal "[$(nodo 40 Video/Source $P idle),$(nodo 50 Stream/Input/Video Discord running),$(enlace 40 50 active)]")"
igual "un enlace parado no cuenta" "" \
    "$(portal "[$(nodo 40 Video/Source $P idle),$(nodo 50 Stream/Input/Video Discord idle),$(enlace 40 50 paused)]")"
igual "objetos sin info (recién borrados)" $'share\tPantalla' \
    "$(portal "[{\"type\":\"PipeWire:Interface:Node\",\"info\":null},$(nodo 40 Video/Source $P running)]")"
igual "pw-dump vacío" "" "$(portal "")"
igual "pw-dump cortado" "" "$(portal '[{"type":' | grep -v '^jq:')"

# ── Grabadores ────────────────────────────────────────────────────────────────
grabadores() {
    local linea pid argv
    printf '%s\n' "$@" > "$T/procesos"
    for linea in "$@"; do
        [[ -n "$linea" ]] || continue
        read -r pid argv <<< "$linea"
        mkdir -p "$T/proc/$pid"
        printf '%s\0' "${argv%% *}" > "$T/proc/$pid/cmdline"
    done
    con 'fuentes_grabadores; printf %s "$estado_grabadores"'
}
igual "nombre corto, ruta completa y nombre de más de 15 letras" \
    $'record\twf-recorder\nrecord\tgpu-screen-recorder\nrecord\tobs' \
    "$(grabadores '10 /usr/bin/wf-recorder -f a.mp4' '11 gpu-screen-recorder -w x' '12 obs' '13 /opt/obs')"
igual "parecidos que no graban" "" \
    "$(grabadores '20 /usr/bin/obsidian' '21 bash /x/grabar-pantalla.sh' '22 nvim notas-obs' '23 wf-recorder-gui' '24 editor /usr/bin/wf-recorder' '25 editor /usr/bin/obs')"
igual "nada en marcha" "" "$(grabadores '')"
: > "$T/procesos"

# ── JSON ──────────────────────────────────────────────────────────────────────
echo '{"active":true,"sources":[{"kind":"share","app":"Discord"}]}' > "$SALIDA"
con emitir >/dev/null
igual "el primer estado vacío pisa el JSON de la sesión anterior" false "$(jq -r .active "$SALIDA")"
salida=$(con 'estado_portal=$'\''share\tMi "app" \\ rara'\''; estado_grabadores=$'\''record\tobs'\''; emitir
    a=$(stat -c %i "$SALIDA"); emitir; b=$(stat -c %i "$SALIDA"); [[ $a == "$b" ]] && echo igual')
igual "sin cambios no reescribe" igual "$salida"
igual "nombres escapados y ambas fuentes" 'true share:Mi "app" \ rara record:obs' \
    "$(jq -r '[(.active|tostring), (.sources[]|"\(.kind):\(.app)")]|join(" ")' "$SALIDA")"

mkdir -p "$T/config/gigishell"
resultado=$(con 'estado_portal=$'\''share\tCharla'\''; SALIDA="$1/config/gigishell/estado.json";
    mv() { return 1; }; emitir; primero=$?; unset -f mv; emitir; echo "$primero $(jq -r .active "$SALIDA")"' "$T")
igual "un fallo al publicar vuelve a intentarse" "1 true" "$resultado"
XDG_ALT="$T/config"
echo '{"screencastIndicator":false}' > "$XDG_ALT/gigishell/preferences.json"
echo obsoleto > "$XDG_ALT/gigishell/screencast.json"
aislado XDG_CONFIG_HOME="$XDG_ALT" "$BASH_REAL" "$COPIA"
igual "preferencias y estado usan el directorio XDG" no "$([[ -e $XDG_ALT/gigishell/screencast.json ]] && echo si || echo no)"

echo '{"screencastIndicator":false}' > "$PREFS"
con 'echo sigue' > "$T/sal"
igual "desactivado: sale y borra el JSON" "no" "$([[ -e $SALIDA || -s $T/sal ]] && echo si || echo no)"
echo 'roto{' > "$PREFS"
igual "preferencias rotas: activado" "sigue" "$(con 'echo sigue')"
rm -f "${PREFS:?}"

# El monitor y AGS deben coincidir aunque las rutas XDG y HOME sean distintas.
mkdir -p "$T/xdg/gigishell"
echo '{"screencastIndicator":false}' > "$T/xdg/gigishell/preferences.json"
echo '{}' > "$T/xdg/gigishell/screencast.json"
legacy="$(cat "$SALIDA" 2>/dev/null || true)"
salida=$(aislado XDG_CONFIG_HOME="$T/xdg" "$BASH_REAL" -c 'source "$1"; echo sigue' x "$COPIA")
igual "desactivado desde XDG: sale y borra el JSON XDG" " no" \
    "$salida $([[ -e $T/xdg/gigishell/screencast.json ]] && echo si || echo no)"
igual "deja intacta la salida antigua" "$legacy" "$(cat "$SALIDA" 2>/dev/null || true)"

# ── Filtro de pw-mon (formato de `pw-mon -N -a -p`) ───────────────────────────
evento() {   # alta|changed|removed id [tipo] [línea de propiedad]…
    local que=$1 id=$2 tipo=${3:-}; shift $(( $# < 3 ? $# : 3 ))
    printf '%s:\n\tid: %s\n' "$que" "$id"
    [[ -n "$tipo" ]] && printf '\ttype: PipeWire:Interface:%s (version 3)\n\tproperties:\n' "$tipo"
    local p; for p in "$@"; do printf '\t\t%s\n' "$p"; done
    echo
}
senales() { printf '%s\n' "$1" > "$T/mon"; falso pw-mon "cat '$T/mon'"; con eventos_video_pipewire | grep -c video; }
igual "audio: ni una señal" 0 "$(senales "$(evento added 30 Node 'media.class = "Stream/Output/Audio"')
$(evento added 31 Link 'link.output.node = "30"' 'link.input.node = "32"')
$(evento removed 30)")"
igual "la webcam no despierta" 0 "$(senales "$(evento added 33 Node 'media.class = "Video/Source"' 'node.name = "v4l2_input.falsa"')")"
igual "nodo del portal, enlace, cambio parcial y bajas" 5 "$(senales "$(evento added 40 Node 'media.class = "Video/Source"' 'node.name = "xdg-desktop-portal-hyprland"')

$(evento added 60 Link 'link.output.node = "40"' 'link.input.node = "50"')

$(evento changed 60)

$(evento removed 60)

$(evento removed 40)

$(evento removed 60)")"

# ── PipeWire caído: pw-mon muere nada más arrancar ────────────────────────────
rm -f "${T:?}/dump"
falso pw-mon "echo x >> '$T/arranques'"
: > "$T/arranques"
TOPE=2 aislado "$BASH_REAL" "$GUIONES/screencast-monitor.sh" >/dev/null 2>&1
n=$(grep -c x "$T/arranques")
(( n >= 1 && n <= 3 )) || fallo "resuscripción sin freno: $n arranques de pw-mon en 2 s"
# Y sigue reintentando: cuando vuelva PipeWire, el indicador vuelve con él.
: > "$T/arranques"
TOPE=8 aislado "$BASH_REAL" "$GUIONES/screencast-monitor.sh" >/dev/null 2>&1
n=$(grep -c x "$T/arranques")
(( n >= 2 && n <= 5 )) || fallo "reintentos en 8 s: $n"
fin
