#!/usr/bin/env bash
# Monitor de actualizaciones del SO + drivers de GPU.
#
# Escribe ~/.config/gigishell/updates.json con el número de paquetes de sistema y la
# lista de drivers de GPU pendientes; `Actualizaciones` en la barra lo
# observa con un FileMonitor y muestra un icono + popover cuando hay algo.
#
# Todo el sondeo es SOLO LECTURA y SIN SUDO:
#   - Arch/CachyOS: `checkupdates` (pacman-contrib; sincroniza una BD temporal en la
#     caché del usuario, nunca la del sistema). Fallback: `pacman -Qu`.
#   - Fedora:       `dnf -q check-update` (refresca metadatos en la caché del usuario).
#   - Debian/Ubuntu:`apt list --upgradable` con la caché existente (sin `apt update`).
#
# Preferencias (config/preferences.json), leídas UNA sola vez al arrancar — patrón
# batteryMonitor/tempMonitor: un cambio solo surte efecto reiniciando el script (lo
# que el setter maestro de AGS hace en caliente vía pkill+exec):
#   updatesMonitor        (bool, ausente=true)  maestro; false => borra json y sale
#   updatesPeriodic       (bool, ausente=true)  false => solo arranque y cambios locales
#   updatesIntervalHours  (num,  ausente=3)     horas entre comprobaciones
#   updatesWatchList      ([str], ausente=[])   paquetes vigilados por el usuario:
#       en cuanto UNO de ellos aparece entre las pendientes se deja de mirar la
#       lista (basta uno para avisar) y va a `watched`, que tiene su propio icono.

#
#   updates-monitor.sh            el monitor de fondo de los iconos de la barra
#   updates-monitor.sh --revisar  una revisión completa (sistema, AUR y shell) a petición del
#       usuario: escribe el resultado en stdout y sale. La lanza Ajustes > Actualizaciones.

REVISAR=false
[[ "${1:-}" == --revisar ]] && REVISAR=true

PREFS="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json"
OUT="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/updates.json"

# jq es obligatorio: construimos el JSON con él para escapar bien nombres/versiones.
if ! command -v jq >/dev/null 2>&1; then
    echo "[updates-monitor] jq no está instalado; no se puede generar $OUT" >&2
    exit 0
fi

# ── Preferencias (una sola lectura) ───────────────────────────────────────────
enabled=true; periodic=true; interval_hours=3
if [[ -r "$PREFS" ]]; then
    # `.k // true` sería incorrecto para false literal (jq trata false como ausente),
    # de ahí el has()/tostring explícito.
    enabled=$(jq -r 'if has("updatesMonitor") then (.updatesMonitor|tostring) else "true" end' "$PREFS" 2>/dev/null) || enabled=true
    periodic=$(jq -r 'if has("updatesPeriodic") then (.updatesPeriodic|tostring) else "true" end' "$PREFS" 2>/dev/null) || periodic=true
    interval_hours=$(jq -r 'if has("updatesIntervalHours") then (.updatesIntervalHours|tostring) else "3" end' "$PREFS" 2>/dev/null) || interval_hours=3
fi
[[ "$enabled" == "false" ]] && ! $REVISAR && { rm -f "$OUT"; exit 0; }

# Lista vigilada → conjunto (nombre exacto de paquete). Sin prefs o sin clave, vacía.
declare -A watch_set=()
if [[ -r "$PREFS" ]]; then
    while IFS= read -r w; do
        [[ -n "$w" ]] && watch_set["$w"]=1
    done < <(jq -r '(.updatesWatchList // []) | if type=="array" then .[] | strings else empty end' "$PREFS" 2>/dev/null)
fi
# Saneo del intervalo: entero ≥1, si no 3.
[[ "$interval_hours" =~ ^[0-9]+$ ]] && (( interval_hours >= 1 )) || interval_hours=3

# ── Detección de distro (una vez) ─────────────────────────────────────────────
# mgr: arch | fedora | debian | ""(desconocida). update_cmd: el comando que abrirá
# el botón "Actualizar" del popover.
mgr=""; update_cmd=""
if [[ -r /etc/os-release ]]; then
    id=$(. /etc/os-release 2>/dev/null; echo "$ID $ID_LIKE" | tr 'A-Z' 'a-z')
else
    id=""
fi
case " $id " in
    *" arch "*|*cachyos*|*manjaro*|*endeavouros*) mgr=arch;   update_cmd="sudo pacman -Syu" ;;
    *fedora*|*rhel*|*centos*|*" nobara "*)        mgr=fedora; update_cmd="sudo dnf upgrade" ;;
    *debian*|*ubuntu*|*" mint "*|*" pop "*)       mgr=debian; update_cmd="sudo apt update && sudo apt upgrade" ;;
esac

# ── Detección de GPU (una vez) ────────────────────────────────────────────────
# Mismo criterio PCI que el instalador: clase 0x03 (VGA/3D/display) y fabricante.
# Leer sysfs con builtins evita lspci/grep y funciona sin pciutils o driver cargado.
# No basta encontrar un dispositivo AMD: también podría ser la CPU o un puente PCI.
has_nvidia=false; has_amd=false
for dispositivo in /sys/bus/pci/devices/*; do
    [[ -r "$dispositivo/class" && -r "$dispositivo/vendor" ]] || continue
    IFS= read -r clase < "$dispositivo/class" || continue
    [[ "$clase" == 0x03* ]] || continue
    IFS= read -r fabricante < "$dispositivo/vendor" || continue
    case "$fabricante" in
        0x10de) has_nvidia=true ;;
        0x1002|0x1022) has_amd=true ;;
    esac
done

# ¿El nombre de paquete corresponde a un driver de GPU de un fabricante presente?
is_gpu() {
    local n=${1%%:*}  # APT puede añadir :amd64/:i386 al nombre del paquete.
    if $has_nvidia && [[ "$n" == *nvidia* ]]; then return 0; fi
    if $has_amd; then
        # Mesa/RADV, drivers Xorg y firmware Radeon; las bibliotecas compartidas
        # DRM/VA-API/Vulkan también afectan al stack AMD, incluidas las de 32 bits.
        case "$n" in
            *mesa*|*radeon*|*amdgpu*|*amdvlk*|xf86-video-ati|xserver-xorg-video-ati|\
            firmware-amd-graphics|amd-gpu-firmware|\
            libdrm|lib32-libdrm|libdrm2|libdrm-amdgpu1|\
            libva|lib32-libva|libva[0-9]*|libva-drm*|libva-x11*|libva-wayland*|\
            vulkan-icd-loader|lib32-vulkan-icd-loader|vulkan-loader|libvulkan1) return 0 ;;
        esac
    fi
    return 1
}

# ¿Es una actualización de kernel? Cubre arch/cachyos (linux, linux-lts, linux-zen,
# linux-cachyos*, linux-*-headers, linux-firmware), debian (linux-image-*,
# linux-headers-*) y fedora (kernel, kernel-core, kernel-modules…).
# `util-linux` no casa: exigimos que EMPIECE por linux-/kernel-.
is_kernel() {
    local n=$1
    [[ "$n" == "linux" || "$n" == linux-* || "$n" == "kernel" || "$n" == kernel-* ]]
}

# ── Obtención de pendientes ───────────────────────────────────────────────────
# `pacman -Qu` sale con 1 tanto sin pendientes como al fallar: solo el fallo escribe en stderr.
# Con rc 0 los avisos mezclados no estorban: collect_updates filtra por formato.
consultar_pacman() {
    local out
    if out=$(pacman -Qu 2>&1); then printf '%s\n' "$out"; return 0; fi
    [[ -z "$out" ]] || return 1
    # En local, la BD del sistema puede ser anterior a la de checkupdates que publicó el aviso:
    # que no vea pendientes no prueba que se hayan instalado.
    [[ "$1" != local ]] || ! aviso_sin_instalar
}

# ¿Algún paquete con icono sigue instalado en la versión que tenía al publicarse?
aviso_sin_instalar() {
    local name from
    while IFS=$'\t' read -r name from; do
        [[ "$(pacman -Q -- "$name" 2>/dev/null)" == "$name $from" ]] && return 0
    done < <(jq -r '.kernel[]?, .gpu[]?, .watched[]? | [.name, .from] | @tsv' "$OUT" 2>/dev/null)
    return 1
}

# Emite por stdout líneas "nombre<TAB>versión_vieja<TAB>versión_nueva" (vieja/nueva
# pueden ir vacías si el gestor no las expone). Va a prioridad baja para no molestar.
collect_updates() {
    local modo=${1:-red} out rc
    case "$mgr" in
        arch)
            local opciones=() cache_bd="${CHECKUPDATES_DB:-${TMPDIR:-/tmp}/checkup-db-$UID}"
            [[ "$modo" == local ]] && opciones=(--nosync)
            if [[ "$modo" == local && ! -d "$cache_bd/sync" ]]; then
                # /tmp puede vaciarse entre sesiones; --nosync no detecta ese error.
                out=$(consultar_pacman "$modo") || return 1
            elif command -v checkupdates >/dev/null 2>&1; then
                out=$(nice -n19 ionice -c3 checkupdates "${opciones[@]}" 2>/dev/null)
                rc=$?
                # 2 significa que no quedan pendientes; un error no debe borrar avisos.
                if (( rc != 0 && rc != 2 )); then
                    [[ "$modo" == local ]] || return 1
                    out=$(consultar_pacman "$modo") || return 1
                fi
            else
                out=$(consultar_pacman "$modo") || return 1
            fi
            # Formato: "name oldver -> newver"
            awk 'NF>=4 && $3=="->" {print $1"\t"$2"\t"$4}' <<< "$out"
            ;;
        fedora)
            local opciones=()
            [[ "$modo" == local ]] && opciones=(--cacheonly)
            out=$(nice -n19 ionice -c3 dnf -q "${opciones[@]}" check-update 2>/dev/null)
            rc=$?
            (( rc == 0 || rc == 100 )) || return 1
            # rc 100 = hay updates, 0 = ninguna; los errores conservan el JSON. Líneas:
            # "name.arch   version   repo". Saltamos cabeceras/obsoletos.
            awk 'NF==3 && $1 !~ /^(Obsoleting|Last|Security:)/ {
                     name=$1; sub(/\.(x86_64|noarch|i686|aarch64|armv7hl)$/,"",name);
                     print name"\t\t"$2 }' <<< "$out"
            ;;
        debian)
            out=$(nice -n19 ionice -c3 apt list --upgradable 2>/dev/null) || return 1
            # "name/repo newver arch [upgradable from: oldver]"
            awk -F'[ /]' '/upgradable from:/ {
                     old=$0; sub(/.*upgradable from: */,"",old); sub(/].*/,"",old);
                     print $1"\t"old"\t"$3 }' <<< "$out"
            ;;
    esac
}

# ── Una comprobación → escritura atómica de $OUT ──────────────────────────────
run_check() {
    local pendientes
    pendientes=$(collect_updates "${1:-red}") || return 1
    publicar_pendientes "$pendientes"
}

publicar_pendientes() {
    local pendientes=$1
    # Tres cubos: kernel e drivers de GPU son las "importantes" (las únicas que hacen
    # aparecer el icono en la barra); el resto son actualizaciones normales de
    # paquetes/dependencias, que solo se listan al abrir el popover.
    local gpu_tsv="" kernel_tsv="" watched_tsv="" sys_names="" sys_count=0
    # La lista vigilada se consulta hasta el PRIMER acierto: con uno ya hay aviso, y
    # a partir de ahí los paquetes siguen su clasificación normal.
    local watching=false
    (( ${#watch_set[@]} > 0 )) && watching=true
    if [[ -n "$mgr" ]]; then
        local name from to
        while IFS=$'\t' read -r name from to; do
            [[ -z "$name" ]] && continue
            if $watching && [[ -n "${watch_set[$name]:-}" ]]; then
                watched_tsv="$name"$'\t'"$from"$'\t'"$to"$'\n'
                watching=false
            elif is_gpu "$name"; then
                gpu_tsv+="$name"$'\t'"$from"$'\t'"$to"$'\n'
            elif is_kernel "$name"; then
                kernel_tsv+="$name"$'\t'"$from"$'\t'"$to"$'\n'
            else
                sys_count=$(( sys_count + 1 ))
                (( sys_count <= 20 )) && sys_names+="$name"$'\n'
            fi
        done <<< "$pendientes"
    fi

    local dir tmp
    dir=$(dirname "$OUT")
    [[ -d "$dir" ]] || mkdir -p "$dir"
    tmp=$(mktemp "$dir/.updates.XXXXXX") || return
    jq -n \
        --arg     distro    "${mgr:-unknown}" \
        --arg     cmd       "$update_cmd" \
        --argjson system    "$sys_count" \
        --arg     kernel    "$kernel_tsv" \
        --arg     gpu       "$gpu_tsv" \
        --arg     watched   "$watched_tsv" \
        --arg     sample    "$sys_names" \
        'def paquetes: split("\n") | map(select(length>0) | split("\t")
             | {name:.[0], from:(.[1]//""), to:(.[2]//"")});
         {checkedAt:(now|floor), distro:$distro, updateCmd:$cmd,
          system:$system, kernel:($kernel|paquetes), gpu:($gpu|paquetes),
          watched:($watched|paquetes),
          systemSample:($sample|split("\n")|map(select(length>0)))}' > "$tmp" 2>/dev/null \
        && mv -f "$tmp" "$OUT" || rm -f "$tmp"
}

# ── Revisión a petición (--revisar) ───────────────────────────────────────────
# Añade a cada línea de collect_updates la prioridad con la que la barra trata el paquete:
# watched | gpu | kernel | "" (normal). Aquí cuentan TODOS los vigilados, no solo el primero.
con_prioridad() {
    local name from to prioridad
    while IFS=$'\t' read -r name from to; do
        [[ -z "$name" ]] && continue
        prioridad=""
        if [[ -n "${watch_set[$name]:-}" ]]; then prioridad=watched
        elif is_gpu "$name"; then prioridad=gpu
        elif is_kernel "$name"; then prioridad=kernel
        fi
        printf '%s\t%s\t%s\t%s\n' "$name" "$from" "$to" "$prioridad"
    done <<< "$1"
}

# yay y paru salen con 1 tanto si no hay nada como si falla la red: solo el fallo escribe en stderr.
pendientes_aur() {
    local out err rc
    err=$(mktemp) || return 1
    out=$(timeout 60 "$1" -Qua --color never 2>"$err"); rc=$?
    if (( rc != 0 )) && [[ -z "$out" && -s "$err" ]]; then rm -f "$err"; return 1; fi
    rm -f "$err"
    awk 'NF>=4 && $3=="->" && $NF!="[ignored]" {print $1"\t"$2"\t"$4}' <<< "$out"
}

# Primera línea: la rama. Después, un resumen de commit por línea, del más nuevo al más antiguo.
pendientes_shell() {
    local rama
    local -a g=(git "--git-dir=$REPO_SHELL")
    rama=$("${g[@]}" symbolic-ref --quiet --short HEAD) || return 1
    # Sin terminal donde preguntar: que un remoto con credenciales falle en vez de colgarse.
    GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="ssh -o BatchMode=yes" \
        timeout 60 "${g[@]}" fetch --quiet origin "+refs/heads/$rama:refs/remotes/origin/$rama" \
        </dev/null >/dev/null 2>&1 || return 1
    printf '%s\n' "$rama"
    "${g[@]}" log --format=%s "HEAD..refs/remotes/origin/$rama" 2>/dev/null
}

REPO_SHELL="$HOME/.local/share/gigishell/repo.git"
revisar() {
    local sistema="" aur="" shell="" ayudante="" pendientes
    local estado_sistema=no_disponible estado_aur=no_disponible estado_shell=no_disponible
    if [[ -n "$mgr" ]]; then
        if pendientes=$(collect_updates red); then
            estado_sistema=ok
            sistema=$(con_prioridad "$pendientes")
            # La barra se pone al día con lo mismo, sin una segunda consulta.
            [[ "$enabled" == false ]] || publicar_pendientes "$pendientes"
        else
            estado_sistema=error
        fi
    fi
    if [[ "$mgr" == arch ]]; then
        # Mismo orden que install.sh.
        if command -v yay >/dev/null 2>&1; then ayudante=yay
        elif command -v paru >/dev/null 2>&1; then ayudante=paru
        fi
        if [[ -n "$ayudante" ]]; then
            if pendientes=$(pendientes_aur "$ayudante"); then
                estado_aur=ok
                aur=$(con_prioridad "$pendientes")
            else
                estado_aur=error
            fi
        fi
    fi
    if [[ -d "$REPO_SHELL" ]] && command -v git >/dev/null 2>&1; then
        if shell=$(pendientes_shell); then estado_shell=ok; else estado_shell=error; shell=""; fi
    fi
    jq -n \
        --arg cmd "$update_cmd" --arg gestor "$mgr" --arg ayudante "$ayudante" \
        --arg es "$estado_sistema" --arg sistema "$sistema" \
        --arg ea "$estado_aur" --arg aur "$aur" \
        --arg eg "$estado_shell" --arg shell "$shell" \
        'def lineas: split("\n") | map(select(length>0));
         def paquetes: lineas | map(split("\t")
             | {name:.[0], from:(.[1]//""), to:(.[2]//""), prioridad:(.[3]//"")});
         ($shell|lineas) as $s |
         {revisado:(now|floor), gestor:$gestor, ayudante:$ayudante, updateCmd:$cmd,
          sistema:{estado:$es, paquetes:($sistema|paquetes)},
          aur:{estado:$ea, paquetes:($aur|paquetes)},
          shell:{estado:$eg, rama:($s[0]//""), pendientes:([($s|length)-1,0]|max), cambios:$s[1:21]}}'
}

# ── Vigilancia de la BD de paquetes ───────────────────────────────────────────
# La escucha permanece activa durante las comprobaciones y el gate de juego:
# recrear inotifywait en cada espera perdía las instalaciones que acababan mientras
# consultábamos pendientes y dejaba el aviso pegado hasta el siguiente intervalo.
db_path=""
case "$mgr" in
    arch)   db_path=/var/lib/pacman
            if command -v pacman-conf >/dev/null 2>&1; then
                ruta_bd=$(pacman-conf DBPath 2>/dev/null)
                [[ -d "$ruta_bd" ]] && db_path=${ruta_bd%/}
            fi ;;
    debian) db_path=/var/lib/dpkg ;;
    fedora) for p in /usr/lib/sysimage/rpm /var/lib/rpm; do
                [[ -d "$p" ]] && { db_path=$p; break; }
            done ;;
esac
have_inotify=false
command -v inotifywait >/dev/null 2>&1 && [[ -n "$db_path" && -r "$db_path" ]] && have_inotify=true

DB_EVENTS=(-e create,delete,close_write,moved_to)
FILTRO_BD=()
if [[ "$mgr" == arch ]]; then
    # La calma de /local no implica fin de transacción: los hooks de pacman pueden
    # tardar minutos sin tocarla. El borrado del bloqueo sí marca la salida completa.
    DB_EVENTS=(-e delete,moved_from)
    FILTRO_BD=(--include '/db[.]lck$')
fi

vigilante_pid=""
eventos_fd=""
detener_vigilancia() {
    if [[ -n "$vigilante_pid" ]]; then
        kill "$vigilante_pid" 2>/dev/null
        wait "$vigilante_pid" 2>/dev/null
        vigilante_pid=""
    fi
    [[ -n "$eventos_fd" ]] && exec {eventos_fd}<&-
    eventos_fd=""
}
trap detener_vigilancia EXIT

iniciar_vigilancia() {
    $have_inotify || return 0
    # Un pipe anónimo basta: no se crean archivos ni una cola persistente. La
    # confirmación inicial evita empezar la consulta antes de instalar el watch.
    exec {eventos_fd}< <(LC_ALL=C exec inotifywait -m --format '%f' \
        "${DB_EVENTS[@]}" "${FILTRO_BD[@]}" "$db_path" 2>&1)
    vigilante_pid=$!
    if blocking confirmar_vigilancia; then
        return 0
    fi
    detener_vigilancia
    have_inotify=false
}

confirmar_vigilancia() {
    trap - EXIT TERM INT
    local evento
    while IFS= read -r -u "$eventos_fd" evento; do
        [[ "$evento" == 'Watches established.' ]] && return 0
    done
    return 1
}

# Bash DIFIERE las señales mientras espera a un hijo en primer plano: con un
# `sleep` de 3h delante,
# un SIGTERM —el `pkill` que hace el toggle maestro de AGS al desactivarlo— quedaría
# pendiente hasta que ese hijo acabara, y el script seguiría vivo reescribiendo
# updates.json. Lanzando el hijo en segundo plano y esperándolo con `wait`, la señal
# se procesa al instante.
_child=""
_on_term() {
    if [[ -n "$_child" ]]; then
        kill "$_child" 2>/dev/null
        wait "$_child" 2>/dev/null
        _child=""
    fi
    exit 0
}
trap _on_term TERM INT

blocking() {
    "$@" >/dev/null 2>&1 &
    _child=$!
    wait "$_child"
    local rc=$?
    _child=""
    return $rc
}

esperar_eventos_bd() {
    # Se ejecuta como hijo de blocking: wait atiende incluso una señal recibida
    # justo antes del read. El hijo no debe heredar la limpieza del vigilante.
    trap - EXIT TERM INT
    local evento
    IFS= read -r "$@" -u "$eventos_fd" evento || return $?
    while IFS= read -r -t 5 -u "$eventos_fd" evento; do :; done
    return 0
}

# Espera hasta la próxima comprobación. Los eventos usan la caché existente, sin
# red; solo el arranque y el intervalo sincronizan los repositorios.
modo_comprobacion=red
wait_next() {
    modo_comprobacion=red
    local rc timeout espera=${1:-$(( interval_hours * 3600 ))}
    while $have_inotify; do
        timeout=()
        # Si empieza otra transacción durante la calma, seguimos esperando su fin.
        if [[ -n "${1:-}" || "$periodic" == true ]] && ! [[ "$mgr" == arch && -e "$db_path/db.lck" ]]; then
            timeout=(-t "$espera")
        fi
        blocking esperar_eventos_bd "${timeout[@]}"
        rc=$?
        if (( rc == 0 )); then
            [[ "$mgr" == arch && -e "$db_path/db.lck" ]] && continue
            modo_comprobacion=local
            return 0
        fi
        (( rc > 128 )) && return 0  # venció el intervalo
        detener_vigilancia         # EOF/error: conservar el respaldo periódico
        have_inotify=false
    done
    [[ -z "${1:-}" && "$periodic" == false ]] && return 1
    blocking sleep "$espera"
    return 0
}

esperar_mantenimiento() {
    # El gate aplaza la búsqueda por red, pero sigue retirando avisos ya instalados.
    # El ámbito local conserva la consulta de red pendiente en el bucle principal.
    local modo_comprobacion=red
    wait_next "$1" || return 0
    [[ "$modo_comprobacion" == local ]] && run_check local
    return 0
}

comprobar_pendientes() {
    local modo=${1:-red}
    # El gate compartido lee runtime-state.json y aplaza la consulta mientras juegas.
    # Solo la búsqueda por red espera; retirar avisos ya instalados sigue siendo local.
    [[ "$modo" == red ]] && gaming_gate_wait updates
    run_check "$modo"
}

# ── Bucle principal ───────────────────────────────────────────────────────────
# A petición del usuario: ni espera al gate de juego ni se queda vigilando.
if $REVISAR; then revisar; exit; fi

# El gate aplaza solo la sincronización por red. Su durmiente reutiliza la escucha
# de paquetes para atender instalaciones sin salir del ahorro ni despertar la radio.
GAMING_GATE_SLEEP=esperar_mantenimiento
# shellcheck source=lib/gaming-gate.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/gaming-gate.sh" 2>/dev/null; then
    gaming_gate_wait() { :; }   # sin la librería, el monitor sigue como siempre
fi

iniciar_vigilancia
# Retira el estado obsoleto de una sesión anterior aunque la búsqueda esté pausada.
[[ "$mgr" == arch && -e "$db_path/db.lck" ]] || run_check local
while true; do
    comprobar_pendientes "$modo_comprobacion"
    wait_next || break
done
