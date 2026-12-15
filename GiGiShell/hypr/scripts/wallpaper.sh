#!/bin/bash
# Gestor de wallpaper de GiGiShell. Aplica fondos; NO decide cuál.
#
#   wallpaper.sh              -> arranque: respeta randomOnStart
#   wallpaper.sh --random     -> sorteo forzado ahora (botón "Aleatorio" de Orion)
#   wallpaper.sh --auto       -> reevaluar la franja horaria actual (planificador de AGS)
#   wallpaper.sh --grupo <id> -> aplicar la variante que toque de ese grupo (Orion)
#   wallpaper.sh <ruta>       -> aplicar ese archivo (clic en una miniatura suelta)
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

pick_random_plano() {
    ls "$WALLPAPER_DIR"/*.{jpg,jpeg,png,webp} 2>/dev/null | shuf -n 1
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

transicion() {
    transicion_permitida || return 1
    pkill -f -- "$TRANSICION_BIN " 2>/dev/null
    local rc=0
    "$TRANSICION_BIN" --nuevo "$1" "${TRANSICION_ARGS[@]}" || rc=$?
    [[ $rc -eq 0 || $rc -eq 143 ]]
}

apply() {
    local wp="$1" grupo="$2"
    [[ -z "$wp" || ! -f "$wp" ]] && return 1
    # Primero el estado: AGS recalcula el acento mientras corre la animación, y todo el
    # escritorio cambia a la vez.
    save_current "$wp" "$grupo"
    transicion "$wp" && return 0
    awww img "$wp" \
        "${TRANSICION[@]}" \
        --transition-fps 60 \
        --transition-step 90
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
