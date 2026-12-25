#!/bin/bash
# Gestor de wallpaper de GiGiShell. Aplica fondos; NO decide cuál.
#
#   wallpaper.sh              -> arranque: respeta randomOnStart
#   wallpaper.sh --random     -> sorteo forzado ahora (botón "Aleatorio" de Orion)
#   wallpaper.sh --auto       -> reevaluar la franja horaria actual (planificador de AGS)
#   wallpaper.sh --grupo <id> -> aplicar la variante que toque de ese grupo (Orion)
#   wallpaper.sh <ruta>       -> aplicar ese archivo (clic en una miniatura suelta)
#   wallpaper.sh --refrescar  -> repreparar el fondo PUESTO tras editar su ficha en Orion (corrección
#                                de imagen, controles de vídeo), sin transición ni cambiar de fondo
#
# QUIÉN DECIDE: `wallpaper-select.py`, y este script solo aplica lo que le diga.
# La elección tiene DOS disparadores —el arranque (aquí, en t=0, antes de que AGS
# exista) y el cambio de franja (AGS)— así que vive en un solo sitio o acaban
# discrepando en silencio. El modelo de franjas y grupos está documentado en
# `lib/seleccion_fondos.py`.
#
# Config de franjas/grupos: ~/.config/gigishell/wallpapers.json (la escribe Orion).
# Estado: ~/.config/gigishell/wallpaper.json -> { randomOnStart, current, currentGroup }
#   - randomOnStart: lo escribe AGS (toggle). Ausente => true.
#   - current / currentGroup: los escribe este script cada vez que aplica.
# El reparto (bash es dueño de lo aplicado, AGS del toggle) evita que uno pise el
# campo del otro: ambos hacen read-modify-write preservando lo ajeno.
#
# `currentGroup` es lo que permite que un grupo CONSERVE SU IDENTIDAD al cambiar
# de franja: sin él, al reevaluar solo se vería una ruta suelta y no habría forma
# de saber que hay que mudar de variante en vez de sortear un fondo nuevo.
#
# FAIL-OPEN: si el selector falla (falta python, JSON corrupto, un bug), se cae
# al sorteo plano de toda la vida. El fondo del escritorio no puede depender de
# que esta función esté sana.

WALLPAPER_DIR="$(readlink -f "$(dirname "$(readlink -f "$0")")/../..")/Wallpapers"
CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/wallpaper.json"
SELECT="$(dirname "$(readlink -f "$0")")/wallpaper-select.py"

# Formatos y carpeta de vídeos: una sola lista para bash, Python y AGS (lib/formatos-fondo.json).
FORMATOS="$(dirname "$(readlink -f "$0")")/lib/formatos-fondo.json"
PREPARAR="$(dirname "$(readlink -f "$0")")/preparar-fondo.py"

# ¿Es un vídeo, por su extensión? Sin poder leer la lista: no (se tratará como imagen).
ff_es_video() {
    local e
    shopt -s nocasematch
    while IFS= read -r e; do
        [[ -n "$e" && "$1" == *"$e" ]] && { shopt -u nocasematch; return 0; }
    done < <(jq -r '.video[]' "$FORMATOS" 2>/dev/null)
    shopt -u nocasematch
    return 1
}

# Respaldo cuando el selector no funciona: así que nada de python. Si tampoco hay jq, solo imágenes.
pick_random_plano() {
    local -a exts=() candidatos=()
    local sub dir f raiz
    mapfile -t exts < <(jq -r '(.imagen + .video)[]' "$FORMATOS" 2>/dev/null)
    (( ${#exts[@]} )) || exts=(.jpg .jpeg .png .webp)
    sub="$(jq -r '.subcarpetaVideos // "Fondos"' "$FORMATOS" 2>/dev/null)"
    shopt -s nullglob nocasematch
    # Cada carpeta y un nivel de subcarpetas, con las reglas de lib/formatos_fondo.py.
    for raiz in "$WALLPAPER_DIR" "$(xdg-user-dir VIDEOS 2>/dev/null || echo "$HOME/Videos")/${sub:-Fondos}"; do
        for dir in "$raiz" "$raiz"/*/; do
            dir="${dir%/}"
            [[ "$dir" != "$raiz" && ( -L "$dir" || -e "$dir/project.json" ) ]] && continue
            for f in "$dir"/*; do
                [[ -f "$f" ]] || continue
                for e in "${exts[@]}"; do [[ "$f" == *"$e" ]] && { candidatos+=("$f"); break; }; done
            done
        done
    done
    shopt -u nullglob nocasematch
    (( ${#candidatos[@]} )) && printf '%s\n' "${candidatos[@]}" | shuf -n 1
}

# ⚠️ UN ESTADO VACÍO O CORRUPTO SE REESCRIBE ENTERO, no se parchea. `jq` con un
# fichero de 0 bytes NO falla: no lee ningún valor, no emite nada y SALE 0, así
# que la rama de parcheo daba por bueno un `$tmp` vacío y lo movía encima — el
# fichero se quedaba a 0 bytes para siempre y cada aplicación posterior lo
# reconfirmaba. Visto en vivo: el fondo se aplicaba bien (awww lo mostraba) pero
# `current` no se guardaba nunca, y AGS —que lee este fichero— se quedaba sin
# saber qué fondo hay puesto, con lo que el acento adaptativo dejaba de teñir el
# shell sin un solo error por ningún lado. De ahí que se compruebe que el
# original parsea Y que la salida no viene vacía antes de mover.
save_current() {
    local wp="$1" grupo="$2"
    command -v jq >/dev/null 2>&1 || return 0
    mkdir -p "$(dirname "$CONFIG")"
    # ⚠️ EL TEMPORAL VA EN LA MISMA CARPETA QUE EL DESTINO, no en /tmp. /tmp es
    # tmpfs y ~/.config otro sistema de ficheros, así que el `mv` no podía ser un
    # rename(): borraba wallpaper.json y lo creaba de nuevo (inode nuevo, medido
    # con inotifywait: DELETE + CREATE + MODIFY). Eso deja una ventana sin fichero
    # y obliga al Gio.FileMonitor de AGS a re-engancharse a otro inode — de ese
    # monitor dependen el acento adaptativo y el resaltado de Orion. En la misma
    # carpeta el mv es un rename atómico (MOVED_TO) y el fichero nunca falta.
    if [[ -s "$CONFIG" ]] && jq -e 'type == "object"' "$CONFIG" >/dev/null 2>&1; then
        local tmp
        tmp="$(mktemp -p "$(dirname "$CONFIG")" .wallpaper.json.XXXXXX)" || return 0
        if jq --arg c "$wp" --arg g "$grupo" \
              '.current = $c | .currentGroup = $g' "$CONFIG" > "$tmp" 2>/dev/null \
           && [[ -s "$tmp" ]]; then
            mv "$tmp" "$CONFIG"
        else
            rm -f "$tmp"
        fi
    else
        local tmp
        tmp="$(mktemp -p "$(dirname "$CONFIG")" .wallpaper.json.XXXXXX)" || return 0
        if jq -n --arg c "$wp" --arg g "$grupo" \
              '{randomOnStart: true, current: $c, currentGroup: $g}' > "$tmp" \
           && [[ -s "$tmp" ]]; then
            mv "$tmp" "$CONFIG"
        else
            rm -f "$tmp"
        fi
    fi
}

# Efecto de awww: el RESPALDO de la transición del binario (gigishell-transicion-fondo,
# «contagio» o «perfil») cuando falla en sesión, y lo que se usa cuando Ajustes la apaga
# (`transicion_permitida`). En el
# modo arranque el respaldo es el `grow` de awww, y el binario parte del fondo predeterminado (o de
# negro, si no se pudo poner).
TRANSICION=(--transition-type fade --transition-duration 0.5)
TRANSICION_ARGS=()
TRANSICION_BIN="$HOME/.local/bin/gigishell-transicion-fondo"

# La transición del binario (ver transicion-fondo/CLAUDE.md). Devuelve 0 si el fondo quedó puesto.
# ⚠️ Se mata la anterior con `pkill -f` y la ruta, NO con `pkill -x`: el nombre del proceso (comm)
# se trunca a 15 caracteres («gigishell-trans») y `-x` con el nombre entero no casa nunca.
# 143 es SIGTERM: otra llamada la reemplazó y esa se encarga del fondo.
PREFS="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json"

# ¿Toca la transición del binario? Ajustes > Wallpapers (`transicionFondo` en preferences.json):
# "awww" nunca, "ahorro" solo fuera del modo ahorro, "animada" o sin valor siempre. El ahorro
# lo dice AGS en runtime-state.json; sin AGS vivo (el arranque suele ir antes) cuenta como
# apagado. Sin forks: los dos JSON son pequeños y se leen con builtins.
transicion_permitida() {
    local prefs=""
    [[ -r "$PREFS" ]] && { IFS= read -r -d '' prefs < "$PREFS" 2>/dev/null || true; }
    [[ "$prefs" =~ \"transicionFondo\"[[:space:]]*:[[:space:]]*\"([a-z]+)\" ]] || return 0
    case "${BASH_REMATCH[1]}" in
        awww) return 1 ;;
        ahorro)
            # shellcheck source=lib/gaming-gate.sh
            source "$(dirname "$(readlink -f "$0")")/lib/gaming-gate.sh" 2>/dev/null || return 0
            ! modo_ahorro_activo
            ;;
        *) return 0 ;;
    esac
}

# $1: la imagen a la que se anima. $2: el FONDO de verdad (el vídeo, o la imagen sin ajustes): de él
# salen la clave de los mapas de «perfil» y la lista de exclusión (transicion-fondo/CLAUDE.md).
transicion() {
    transicion_permitida || return 1
    pkill -f -- "$TRANSICION_BIN " 2>/dev/null
    local rc=0
    "$TRANSICION_BIN" --nuevo "$1" --clave-de "${2:-$1}" "${TRANSICION_ARGS[@]}" || rc=$?
    [[ $rc -eq 143 ]] && REEMPLAZADO=1
    [[ $rc -eq 0 || $rc -eq 143 ]]
}
REEMPLAZADO=0

# ── Fondos de vídeo (mpvpaper) ────────────────────────────────────────────────
# awww pinta las imágenes; un vídeo lo pinta mpvpaper en la misma capa `background`, ENCIMA de awww
# (Hyprland apila por orden de creación: medido con `hyprctl layers`). Debajo, awww deja puesto el
# primer fotograma: si mpvpaper muere, se ve esa imagen y no negro. Solo hay un mpvpaper a la vez.
#
# ⚠️ Al SALIR de un vídeo no basta con matar mpvpaper: la transición anima desde lo que muestra
# awww (el primer fotograma), y el vídeo saltaría atrás justo antes de animar. Se le pide a mpv el
# fotograma que se ve (IPC `screenshot-to-file`; `grim` no sirve, captura también las ventanas), se
# pone en awww sin transición y AHÍ se cierra mpvpaper: la animación parte de esa imagen.
MPV_DIR="${XDG_RUNTIME_DIR:-/tmp}/gigishell"
MPV_PID="$MPV_DIR/mpvpaper.pid"
MPV_SOCK="$MPV_DIR/mpvpaper.sock"
MPV_CONGELADO="$MPV_DIR/fondo-congelado.png"

video_pid() {
    local pid comm
    [[ -r "$MPV_PID" ]] && read -r pid < "$MPV_PID" || return 1
    [[ "$pid" =~ ^[0-9]+$ ]] && read -r comm < "/proc/$pid/comm" 2>/dev/null || return 1
    [[ "$comm" == mpvpaper ]] && echo "$pid"
}

cerrar_video() {
    local pid
    pid="$(video_pid)" && kill "$pid" 2>/dev/null
    rm -f "$MPV_PID" "$MPV_SOCK"
}

congelar_video() {
    video_pid >/dev/null || return 0
    rm -f "$MPV_CONGELADO"
    if python3 -I - "$MPV_SOCK" "$MPV_CONGELADO" 2>/dev/null <<'PY'
import json, socket, sys
s = socket.socket(socket.AF_UNIX)
s.settimeout(2)
s.connect(sys.argv[1])
f = s.makefile("rb")
s.sendall((json.dumps({"command": ["screenshot-to-file", sys.argv[2], "video"]}) + "\n").encode())
while b'"error"' not in (linea := f.readline()):   # saltar los eventos hasta la respuesta
    if not linea:
        sys.exit(1)
sys.exit(0 if b'"success"' in linea else 1)
PY
    then
        [[ -s "$MPV_CONGELADO" ]] && awww img "$MPV_CONGELADO" --transition-type none 2>/dev/null
    fi
    cerrar_video
}

# Bucle sin fin y sin pausa mientras se ve; `-p -a FULL` lo pausa solo cuando está tapado entero
# (pantalla completa), que no se nota. `panscan=1.0` recorta para cubrir, como awww: el primer
# fotograma de mpv casa con el de awww. stdin/stdout fuera: AGS espera a que se cierre la salida de
# este script, y un hijo que la heredase lo dejaría colgado.
# $2: las propiedades de mpv de la ficha del vídeo (`clave=valor` separadas por espacios, de
# preparar-fondo.py: velocidad, volumen, filtro…). Sin ellas, lo de siempre: sin audio.
iniciar_video() {
    cerrar_video
    command -v mpvpaper >/dev/null 2>&1 || return 0
    mkdir -p "$MPV_DIR"
    setsid mpvpaper -p -a FULL \
        -o "loop panscan=1.0 input-ipc-server=$MPV_SOCK ${2:-aid=no hwdec=auto}" \
        ALL "$1" </dev/null >/dev/null 2>&1 &
    echo $! > "$MPV_PID"
}

# Cambia en vivo las propiedades del vídeo en marcha (por IPC: no se reinicia ni salta al principio).
# $1: el JSON de `mpv` que da preparar-fondo.py. rc != 0 si mpv no contesta.
ajustar_video() {
    python3 -I - "$MPV_SOCK" "$1" 2>/dev/null <<'PY'
import json, socket, sys
s = socket.socket(socket.AF_UNIX)
s.settimeout(2)
s.connect(sys.argv[1])
f = s.makefile("rb")
for clave, valor in json.loads(sys.argv[2]).items():
    s.sendall((json.dumps({"command": ["set_property", clave, valor]}) + "\n").encode())
    while b'"error"' not in (linea := f.readline()):   # saltar los eventos hasta la respuesta
        if not linea:
            sys.exit(1)
PY
}

# Lo que sale de preparar-fondo.py, en variables: TIPO, MOSTRAR (la imagen que pinta awww: la copia
# ajustada, o el primer fotograma de un vídeo), PERFIL (true/false), MPV_OPC (para mpvpaper -o) y
# MPV_JSON (para `ajustar_video`). rc 1 si no se pudo preparar.
leer_preparacion() {
    local prep
    prep="$(python3 "$PREPARAR" "$1" 2>/dev/null)" || return 1
    IFS=$'\t' read -r TIPO MOSTRAR PERFIL MPV_OPC MPV_JSON < <(jq -r '[
        .tipo,
        (if .tipo == "video" then .primer else .mostrar end),
        (.perfil != false),
        ((.mpv // {}) | to_entries | map(select(.value != "") | "\(.key)=\(.value)") | join(" ")),
        ((.mpv // {}) | tojson)
    ] | @tsv' <<< "$prep" 2>/dev/null)
    [[ -n "$TIPO" && -f "$MOSTRAR" ]]
}

# Tras editar la ficha del fondo puesto: la imagen ajustada se pone sin transición (es el mismo
# fondo); un vídeo cambia sus propiedades en vivo y, debajo, awww recibe el primer fotograma nuevo.
# Si mpvpaper no responde, se relanza con las opciones nuevas.
refrescar() {
    local wp
    command -v jq >/dev/null 2>&1 || return 0
    wp="$(jq -r '.current // empty' "$CONFIG" 2>/dev/null)"
    [[ -f "$wp" ]] && leer_preparacion "$wp" || return 0
    awww img "$MOSTRAR" --transition-type fade --transition-duration 0.4 2>/dev/null
    if [[ "$TIPO" == video ]]; then
        video_pid >/dev/null && ajustar_video "$MPV_JSON" || iniciar_video "$wp" "$MPV_OPC"
    fi
}

apply() {
    local wp="$1" grupo="$2"
    [[ -z "$wp" || ! -f "$wp" ]] && return 1
    # Un vídeo necesita su primer fotograma (en caché tras la primera vez). Si no se deja leer, no se
    # aplica: rc 1 y el llamador sortea otro. Una imagen que no se pudo ajustar se pone tal cual.
    if ! leer_preparacion "$wp"; then
        ff_es_video "$wp" && return 1
        TIPO=imagen MOSTRAR="$wp" PERFIL=true MPV_OPC=""
    fi
    local tipo="$TIPO" mostrar="$MOSTRAR"
    # Con desenfoque el recorte de «perfil» no casa: sin la clave del fondo, la transición no
    # encuentra sus mapas y anima con «contagio».
    local clave="$wp"
    [[ "$PERFIL" == true ]] || clave="$mostrar"
    # Primero el estado: AGS recalcula el acento mientras corre la animación, y todo el
    # escritorio cambia a la vez.
    save_current "$wp" "$grupo"
    congelar_video
    transicion "$mostrar" "$clave" || awww img "$mostrar" \
        "${TRANSICION[@]}" \
        --transition-fps 60 \
        --transition-step 90
    # La captura congelada ya no hace falta (awww tiene la imagen nueva) y en /run ocupa RAM.
    rm -f "$MPV_CONGELADO"
    # Reemplazado (143): otra llamada ya aplica su fondo y el vídeo de esta taparía el suyo.
    [[ "$tipo" == video && $REEMPLAZADO -eq 0 ]] && iniciar_video "$wp" "$MPV_OPC"
    # El rc ha de ser 0: el `||` de los llamadores (fondo aleatorio, que borra currentGroup) es solo para «nada que aplicar».
    return 0
}

# `awww-daemon` sale a la vez que este script y arranca sin caché (en negro): una
# orden enviada antes de tiempo se pierde y el escritorio se queda negro. Se
# espera a que liste alguna salida, con tope de 5 s.
esperar_daemon() {
    local _
    for _ in {1..50}; do
        [[ -n "$(awww query 2>/dev/null)" ]] && return 0
        sleep 0.1
    done
}

# ⚠️ UN MONITOR EXTERNO NO ENSEÑA IMAGEN NADA MÁS ARRANCAR. Tras el último modeset de Hyprland
# el monitor aún resincroniza la señal, y eso no lo ve ningún cliente de Wayland: los fotogramas
# se entregan igual (medido en el sobremesa, DP-3: sin espera, la animación acababa con la pantalla
# aún en negro). Como no se puede detectar, la espera es un número: `esperaArranqueFondo` de
# preferences.json (Ajustes > Wallpapers, que también puede medirlo), en segundos DESDE QUE ARRANCÓ
# HYPRLAND. Sin él, automática: ESPERA_AUTO_MS con algún monitor externo y 0 con solo un panel
# interno (eDP/LVDS/DSI), el mismo criterio que enseña Ajustes (TarjetaArranque.tsx). Mientras
# tanto awww ya enseña el fondo predeterminado.
ESPERA_AUTO_MS=2800   # = ESPERA_ARRANQUE_AUTO de ags/modulos/ajustes/estado/preferencias.ts
# Con una medición pendiente (`medirEsperaArranque`), AGS enseña un aviso y guarda la espera cuando
# el usuario responde (ags/modulos/medicion-arranque/); aquí se espera a que acabe para animar ya
# con el valor nuevo. Tope en décimas: los 30 s del aviso más el arranque de AGS.
TOPE_MEDICION=400

# Milisegundos desde que arrancó Hyprland: se sube por los padres hasta el proceso `Hyprland` (el
# autostart cuelga de él) y se resta su starttime (campo 22 de /proc/<pid>/stat, en tics de 1/100 s)
# a /proc/uptime. Misma cuenta que ags/modulos/medicion-arranque/edadHyprland.ts. Sin forks.
edad_hyprland_ms() {
    local pid=$$ linea nombre uptime _ i
    local -a campos
    read -r uptime _ < /proc/uptime || return 1
    for i in {1..16}; do
        read -r linea < "/proc/$pid/stat" || return 1
        nombre="${linea#*(}"; nombre="${nombre%)*}"
        read -r -a campos <<< "${linea##*) }"
        if [[ "$nombre" == Hyprland ]]; then
            echo $(( 10#${uptime/[.,]/} * 10 - campos[19] * 10 ))
            return 0
        fi
        pid="${campos[1]}"
        (( pid > 1 )) || return 1
    done
    return 1
}

leer_prefs() {
    PREFS_TXT=""
    [[ -r "$PREFS" ]] && { IFS= read -r -d '' PREFS_TXT < "$PREFS" 2>/dev/null || true; }
}

esperar_pantalla() {
    local i objetivo edad resto fraccion
    leer_prefs
    for (( i = 0; i < TOPE_MEDICION; i++ )); do
        [[ "$PREFS_TXT" =~ \"medirEsperaArranque\"[[:space:]]*:[[:space:]]*true ]] || break
        sleep 0.1
        leer_prefs
    done
    if [[ "$PREFS_TXT" =~ \"esperaArranqueFondo\"[[:space:]]*:[[:space:]]*([0-9]+)(\.([0-9]+))? ]]; then
        local dec="${BASH_REMATCH[3]}000"
        objetivo=$(( 10#${BASH_REMATCH[1]} * 1000 + 10#${dec:0:3} ))
    elif grep -qvE '^: (eDP|LVDS|DSI)-' <<< "$(awww query 2>/dev/null)"; then
        objetivo=$ESPERA_AUTO_MS
    else
        objetivo=0
    fi
    edad="$(edad_hyprland_ms)" || edad=0
    resto=$(( objetivo - edad ))
    (( resto > 0 )) || return 0
    printf -v fraccion '%03d' $(( resto % 1000 ))
    sleep "$(( resto / 1000 )).$fraccion"
    return 0
}

# Fondo predeterminado (hypr/fondo-predeterminado.jpg): lo primero que enseña awww al arrancar, en
# lugar del negro de un daemon sin caché, y el punto de partida de la animación. Va fuera de
# Wallpapers/ para que el sorteo no lo elija. No se guarda en wallpaper.json: no es el fondo de la
# sesión. `awww img` vuelve cuando el daemon lo ha puesto.
FONDO_PREDETERMINADO="$(readlink -f "$(dirname "$(readlink -f "$0")")/../fondo-predeterminado.jpg")"
poner_predeterminado() {
    [[ -f "$FONDO_PREDETERMINADO" ]] && awww img "$FONDO_PREDETERMINADO" --transition-type none 2>/dev/null
}

# Ejecuta el selector y aplica su decisión.
#   rc 0 sin línea  -> no hay nada que cambiar (solo lo produce `auto`). Es
#                      deliberado: reaplicar el mismo fondo dispararía la
#                      transición de awww, un parpadeo en cada comprobación.
#   rc != 0         -> no se pudo decidir; el llamador decide si se repliega.
seleccionar_y_aplicar() {
    local salida grupo ruta
    salida="$(python3 "$SELECT" "$@" 2>/dev/null)" || return 1
    [[ -z "$salida" ]] && return 0
    # ⚠️ No con `IFS=$'\t' read`: el tabulador es espacio en blanco de IFS, así que el `read` se
    # come el del principio y, con un fondo suelto (grupo vacío), la ruta acababa en `grupo`. El
    # `--auto` de las franjas y el `--random` de Orion no aplicaban nunca un fondo suelto.
    grupo="${salida%%$'\t'*}"
    ruta="${salida#*$'\t'}"
    apply "$ruta" "$grupo"
}

case "$1" in
    --random)
        seleccionar_y_aplicar pick || apply "$(pick_random_plano)" ""
        ;;
    --auto)
        # Sin repliegue: si el selector falla no sabemos qué franja rige, y
        # sortear un fondo cualquiera sería un cambio a destiempo y sin motivo
        # visible. Que no pase nada es el fallo correcto aquí.
        seleccionar_y_aplicar auto
        ;;
    --grupo)
        [[ -n "$2" ]] && seleccionar_y_aplicar grupo "$2"
        ;;
    --refrescar)
        refrescar
        ;;
    "")
        # Modo arranque: primero el fondo predeterminado, sin transición, y la animación sale de él
        # hacia el de la sesión. Si no se pudo poner, la animación sale de negro; si la animación
        # falla, awww abre el fondo en círculo.
        TRANSICION=(--transition-type grow --transition-pos center --transition-duration 1.5)
        esperar_daemon
        poner_predeterminado || TRANSICION_ARGS=(--desde-negro)
        esperar_pantalla
        seleccionar_y_aplicar boot || apply "$(pick_random_plano)" ""
        ;;
    *)
        # Ruta específica: el usuario ha elegido un fondo suelto, así que deja de
        # haber grupo vigente. Sin limpiarlo, la próxima reevaluación creería que
        # sigue dentro del grupo anterior y le devolvería una de sus variantes.
        apply "$1" ""
        ;;
esac
