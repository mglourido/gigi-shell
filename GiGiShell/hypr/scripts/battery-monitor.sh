#!/usr/bin/env bash
# Battery monitor daemon — notifies on charging/discharging transitions,
# on entering power-save mode (umbral de AGS, y solo si AGS lo da por activo; ver
# ahorro_segun_ags), on low-battery steps every 2% from 10% to 0% while
# discharging, and on reaching 100% while charging. No battery/power-save warnings
# are ever sent while charging.
#
# Es el ÚNICO emisor de los avisos de batería y del apagado preventivo, con AGS vivo o
# caído: el icono de la barra solo pinta. Por eso no depende de AGS para nada crítico;
# de AGS solo toma, cuando está vivo, si el modo ahorro está activo.
#
# Perf notes: everything in the hot path uses bash builtins only (no forks).
# The only external process spawned during steady state is notify-send, and only
# when an actual notification fires. jq (umbral de ahorro, apagado preventivo) solo
# corre cuando su JSON ha cambiado desde la última lectura: ver config_cambiada.
#
# ── Dirigido por eventos, no por polling ──────────────────────────────────────
# El kernel emite un uevent de `change` en el subsistema `power_supply` cada vez
# que la batería cambia de estado o de capacidad (`power_supply_changed()`), que
# es EXACTAMENTE lo que este script quiere saber. Así que el reloj del bucle es
# `udevadm monitor`, el mismo truco que usb-monitor.sh usa para los pendrives:
# cero sondeos en reposo, y una comprobación por cambio real.
#
# Dos matices, ambos con precedente en este repo:
#
#  · COALESCENCIA. Un enchufe del cargador dispara varios uevents casi a la vez
#    (el AC y la batería son dispositivos distintos, y el driver suele emitir
#    status y capacidad por separado). Sin agrupar saldrían varias pasadas por un
#    solo hecho, y con ellas el riesgo de leer sysfs a medio actualizar — el
#    status ya en "Charging" pero power_now todavía en cero, o sea un "tiempo
#    desconocido" en el popup. Tras el primer evento se espera COALESCE_SECS
#    recogiendo el resto y se comprueba UNA vez, con sysfs ya asentado.
#
#  · RED DE SEGURIDAD. Los uevents de batería los emite el driver, y cuánto de
#    fino los emite depende del firmware ACPI: hay portátiles que avisan de cada
#    1% y otros que se saltan tramos. Un aviso de batería baja que no llega es
#    justo el fallo que no se puede permitir, así que el `read` va con timeout y
#    la comprobación se hace igual si no ha llegado nada. Sigue siendo adaptativo
#    (más corto cerca de un umbral), pero ahora son minutos, no segundos: es una
#    red, no el mecanismo.
#
# Si `udevadm` no está o su stream muere, se cae al bucle de sondeo de siempre
# (poll_loop): degradar a polling es peor, pero quedarse sin monitor es mucho peor.

# shellcheck source=lib/bateria.sh
source "$HOME/.config/hypr/scripts/lib/bateria.sh"
buscar_bateria /sys/class/power_supply
POWER_SAVE_CONFIG="$HOME/.config/power-save/config.json"
AGS_PREFS_CONFIG="$HOME/.config/gigishell/preferences.json"
LOW_THRESHOLDS=(10 8 6 4 2 0)
DEFAULT_POWER_SAVE_THRESHOLD=15
# Marcas de «leído hasta aquí» de cada config (ver config_cambiada). En tmpfs: solo
# importa su mtime, y que una marca de una ejecución anterior sobreviva no confunde a
# nadie, porque la primera lectura de cada ejecución no la consulta.
MARCA_AHORRO="${XDG_RUNTIME_DIR:-/tmp}/gigishell-bateria-ahorro.marca"
MARCA_PREFS="${XDG_RUNTIME_DIR:-/tmp}/gigishell-bateria-prefs.marca"
umbral_leido=false
prefs_leidas=false

# Red de seguridad del bucle por eventos (ver cabecera). Solo entra en juego si el
# driver no emitió el uevent que tocaba; en marcha normal nunca vence.
SAFETY_ACTIVE=180  # discharging and near/under a threshold — keep it responsive
SAFETY_CRITICO=45  # a pocos puntos del apagado preventivo
SAFETY_IDLE=600    # discharging but comfortably above every threshold
SAFETY_CHARGING=900 # charging (not yet full) or already full — nothing urgent
COALESCE_SECS=2    # ventana para agrupar la ráfaga de uevents de un mismo hecho

# Sondeo del modo degradado, cuando no hay udevadm o su stream se cerró.
POLL_ACTIVE=30
POLL_IDLE=60
POLL_CHARGING=90

# Esperas alineadas al reloj (lib/espera.sh), para la red de seguridad y el modo
# degradado. Sin la librería, plazos contados desde ahora, como antes.
# shellcheck source=lib/espera.sh
if ! source "$HOME/.config/hypr/scripts/lib/espera.sh" 2>/dev/null; then
    esperar_alineado() { sleep "$1"; }
    segundos_hasta_alineado() { espera_alineada=$1; }
fi

declare -A notified
charged_notified=false
powersave_notified=false
prev_status=""
power_save_threshold=$DEFAULT_POWER_SAVE_THRESHOLD

# Sin batería (sobremesa) no hay nada que vigilar.
[[ -d "$BATTERY" ]] || exit 0

# Ajuste "Monitor de batería" en Personalización (ags). Se lee UNA sola vez
# aquí al arrancar — nada de polling — así que activar/desactivar el ajuste
# solo surte efecto reiniciando este script (o en el próximo login).
#
# Apagarlo SILENCIA los avisos pero ya no mata el script: el apagado preventivo
# (Ajustes > Energía) cuelga de este mismo bucle y es un ajuste aparte. Salir aquí
# dejaba el equipo sin apagado preventivo por haber quitado unas notificaciones,
# que es justo el fallo que no se ve hasta que la batería se agota.
avisos=true
if command -v jq >/dev/null 2>&1; then
    # NB: plain `.batteryMonitor // "true"` would be wrong — jq's `//` treats a
    # literal `false` as absent too, so it'd always resolve to "true".
    enabled=$(jq -r 'if has("batteryMonitor") then (.batteryMonitor|tostring) else "true" end' \
        "$AGS_PREFS_CONFIG" 2>/dev/null)
    [[ "$enabled" == "false" ]] && avisos=false
fi

# ── Apagado preventivo ────────────────────────────────────────────────────────
# Al llegar a `apagadoPreventivoPct` descargando, lanza apagado-preventivo.sh (aviso,
# cuenta atrás cancelable, cierre ordenado de ventanas y poweroff). La preferencia se
# relee EN VIVO, pero solo con la batería por debajo de APAGADO_TECHO: por encima
# ningún valor del ajuste puede dispararse, así que no se paga ni un fork de jq en
# marcha normal. El disparo se latchea hasta que el equipo cargue — un «Cancelar»
# del usuario tiene que valer hasta entonces, no hasta el siguiente uevent.
APAGADO_SCRIPT="$HOME/.config/hypr/scripts/apagado-preventivo.sh"
APAGADO_TECHO=20            # = PREVENTIVO_MAX de ags (modulos/ajustes/estado/preferencias.ts)
DEFAULT_APAGADO_PCT=3
apagado_lanzado=false
apagado_pct=0               # 0 = desactivado; lo fija leer_apagado
apagado_accion=apagar       # apagar | hibernar; lo fija leer_apagado

# [A] Read every sysfs value once per tick with bash built-in redirects —
#     no subprocess forks; get_capacity and get_time_label use these globals.
read_battery() {
    # energy_* (µWh, µW) o, en las baterías que solo publican carga, charge_* (µAh, µA): los
    # cocientes de abajo salen igual con cualquiera de las dos familias.
    local unidad=energy flujo=power_now
    [[ -e "$BATTERY/energy_now" ]] || { unidad=charge; flujo=current_now; }
    read -r energy_now  < "$BATTERY/${unidad}_now"  2>/dev/null || energy_now=""
    read -r energy_full < "$BATTERY/${unidad}_full" 2>/dev/null || energy_full=""
    # Sin las dos cifras no hay cociente: decide `capacity` (get_capacity).
    [[ -n "$energy_now" && -n "$energy_full" ]] || { energy_now=0; energy_full=0; }
    read -r power_now   < "$BATTERY/$flujo"      2>/dev/null || power_now=0
    power_now=${power_now#-}   # hay drivers que la dan negativa al descargar
    read -r status      < "$BATTERY/status"      2>/dev/null || status=Unknown
}

# Porcentaje redondeado AL MÁS CERCANO con los globales de read_battery, igual que AGS
# (`Math.round(percentage * 100)` en powerState.ts y Bateria.tsx). Antes era techo con un
# comentario que decía «matching AGS»: el icono pasaba a «baja» y a parpadear hasta medio
# punto antes de que saliera el aviso, y el apagado preventivo saltaba medio punto después
# de lo que mostraba el icono.
# Sets global $capacity — no echo/command-substitution, no subshell fork.
# -1 = ilegible. No es un 0 %: con un 0 inventado saltaría el apagado preventivo.
get_capacity() {
    if (( energy_full <= 0 )); then
        read -r capacity < "$BATTERY/capacity" 2>/dev/null || capacity=-1
        return
    fi
    capacity=$(( (energy_now * 100 + energy_full / 2) / energy_full ))
}

# Human-readable time estimate using globals from read_battery (no I/O, no fork).
# Sets global $time_label.
get_time_label() {
    if (( power_now == 0 )); then
        time_label="tiempo desconocido"; return
    fi
    local delta seconds h m
    if [[ "$1" == "Discharging" ]]; then
        delta=$energy_now
    else
        delta=$(( energy_full - energy_now ))
    fi
    seconds=$(( delta * 3600 / power_now ))
    h=$(( seconds / 3600 ))
    m=$(( (seconds % 3600) / 60 ))
    if (( h > 0 )); then time_label="${h}h ${m}min"; else time_label="${m}min"; fi
}

# ¿Hay que releer $1? Sí la primera vez de esta ejecución ($3 = nombre del global que
# lo recuerda) y después solo si su mtime es posterior a la marca $2. `-nt` compara
# mtimes dentro del propio bash y `: >` re-marca sin lanzar procesos, así que la
# pregunta no cuesta un fork; el `jq` solo corre si de verdad cambió algo.
# La marca se pone ANTES de leer: una escritura que coincida con la lectura provoca
# como mucho una relectura de más, nunca un cambio perdido. Sin sitio donde dejar la
# marca, responde siempre que sí — leer de más, como antes, en vez de no leer.
# Los locales llevan `_cc_` porque $3 es un NOMBRE de variable: un local que se llamara
# igual que el global pasado lo taparía, y `${!…}` leería el local.
config_cambiada() {
    local _cc_config=$1 _cc_marca=$2 _cc_leida=$3
    if [[ ${!_cc_leida} == true && -e "$_cc_marca" ]] && ! [[ "$_cc_config" -nt "$_cc_marca" ]]; then
        return 1
    fi
    # El 2>/dev/null va DELANTE: las redirecciones se aplican en orden, y detrás no
    # llegaría a tapar el error de no poder crear la marca.
    : 2>/dev/null > "$_cc_marca"
    printf -v "$_cc_leida" true
    return 0
}

# Mirrors ags' powerSaveActive threshold (~/.config/power-save/config.json).
# Updates global $power_save_threshold in place; jq only when the file changed.
refresh_power_save_threshold() {
    config_cambiada "$POWER_SAVE_CONFIG" "$MARCA_AHORRO" umbral_leido || return 0
    local thr
    thr=$(jq -e '.thresholdPct' "$POWER_SAVE_CONFIG" 2>/dev/null) || thr=$DEFAULT_POWER_SAVE_THRESHOLD
    [[ "$thr" =~ ^[0-9]+$ ]] && power_save_threshold=$thr
}

# [C] Sets globals $urgency and $icon for the given threshold level.
threshold_urgency() {
    if (( $1 <= 8 )); then
        urgency=critical; icon=battery-empty
    else
        urgency=normal;   icon=battery-caution
    fi
}

# El aviso de «Modo ahorro activado» lo da este script (único emisor de los avisos de
# batería, con AGS vivo o caído), pero la DECISIÓN de que hay ahorro es de AGS:
# `powerSaveActive` no se enciende con el modo gaming ni tras «desactivar hasta
# reiniciar», y el umbral por sí solo lo avisaba igualmente. Se consulta por la lib del
# gate (con guarda de pid). Sin la lib, o con AGS caído, manda el umbral, como antes:
# degradar a «avisar de más» y nunca a perder el aviso.
# shellcheck source=lib/gaming-gate.sh
if ! source "$HOME/.config/hypr/scripts/lib/gaming-gate.sh" 2>/dev/null; then
    ahorro_segun_ags() { return 2; }
fi
# Con AGS vivo y aún sin ahorro, el aviso se aplaza sin latchearse y se reintenta pronto
# (AGS puede ir unos segundos por detrás de sysfs). Tope de reintentos rápidos por cruce:
# con el modo gaming puesto el «no» es legítimo y no hay que sondear cada 10 s para siempre;
# pasado el tope manda la red de seguridad, que sigue comprobando sin latchear.
AHORRO_REINTENTO_SECS=10
AHORRO_REINTENTOS=6
ahorro_pendiente=false
reintentos_ahorro=0

NOTIF_APP="Batería"
# shellcheck source=lib/notif.sh
if ! source "$HOME/.config/hypr/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la IDENTIDAD del aviso (deja de poder configurarse por
    # separado en Ajustes > Notificaciones > Sistema), pero NO el aviso: eso sería peor.
    notificar() {
        shift
        local -a _a=(); [[ -n "${NOTIF_APP:-}" ]] && _a=(-a "$NOTIF_APP")
        notify-send -h string:x-gigishell-source:system "${_a[@]}" "$@"
    }
fi

send_notif() {
    [[ "$avisos" == true ]] || return 0
    local evento=$1 urgency=$2 icon=$3 title=$4 body=$5
    notificar "$evento" \
        --urgency="$urgency" \
        --icon="$icon" \
        --expire-time=12000 \
        "$title" "$body"
}

# Deja en $apagado_pct el umbral vigente (0 si está desactivado) y en
# $apagado_accion qué hacer al llegar. Solo se llama
# por debajo de APAGADO_TECHO, así que el fork de jq no toca la marcha normal; y
# ahí tampoco se repite en cada comprobación: solo si preferences.json cambió
# (config_cambiada), y si no, siguen valiendo los globales de la última lectura.
leer_apagado() {
    config_cambiada "$AGS_PREFS_CONFIG" "$MARCA_PREFS" prefs_leidas || return 0
    local v
    v=$(jq -r '[(if has("apagadoPreventivo") then .apagadoPreventivo else true end),
                (.apagadoPreventivoPct // '"$DEFAULT_APAGADO_PCT"'),
                (.apagadoPreventivoAccion // "apagar")] | @tsv' \
        "$AGS_PREFS_CONFIG" 2>/dev/null) || v=""
    local on pct accion
    IFS=$'\t' read -r on pct accion <<< "$v"
    [[ -z "$v" ]] && { on=true; pct=$DEFAULT_APAGADO_PCT; }
    [[ "$pct" =~ ^[0-9]+$ ]] || pct=$DEFAULT_APAGADO_PCT
    [[ "$accion" == hibernar ]] && apagado_accion=hibernar || apagado_accion=apagar
    if [[ "$on" == false ]]; then apagado_pct=0; else apagado_pct=$pct; fi
}

# Una pasada completa: lee sysfs y dispara lo que haya que disparar. Sin efectos
# más allá de las notificaciones y de los globales de latcheo ($notified,
# $prev_status, …), así que da igual quién la llame — el evento o la red de
# seguridad — y da igual que se llame de más: todo aviso está latcheado.
# Deja en $near_threshold si conviene vigilar de cerca (lo leen ambos bucles).
check_battery() {
    read_battery
    get_capacity
    ahorro_pendiente=false
    # Sin porcentaje no se avisa ni se apaga; se vuelve a mirar en la siguiente pasada.
    if (( capacity < 0 )); then near_threshold=false; return; fi

    # ── Status transitions ────────────────────────────────────────────────────
    # [E] Treating prev_status="" as a valid prior state lets the first-boot
    #     Discharging reset fall through the same path without a separate elif.
    if [[ "$status" != "$prev_status" ]]; then
        case "$status" in
            Charging)
                if [[ -n "$prev_status" ]]; then
                    get_time_label Charging
                    send_notif bateria.cargando normal battery-good \
                        "Cargando batería" \
                        "${capacity}% — tiempo para carga completa: ~${time_label}"
                fi
                powersave_notified=false  # charging never shows power-save warnings
                ;;
            Discharging)
                if [[ -n "$prev_status" ]]; then
                    get_time_label Discharging
                    send_notif bateria.descargando normal battery-good \
                        "Desconectado cargador" \
                        "${capacity}% — tiempo restante: ~${time_label}"
                fi
                notified=()           # [B]
                charged_notified=false
                powersave_notified=false
                ;;
        esac
    fi
    # Cualquier estado que no sea descargar rearma el apagado preventivo.
    [[ "$status" != "Discharging" ]] && apagado_lanzado=false

    # [D] Full-charge check unified — covers both Full status and Charging@100%.
    if [[ "$charged_notified" == false ]] && \
       [[ "$status" == "Full" || ("$status" == "Charging" && "$capacity" -ge 100) ]]; then
        send_notif bateria.completa normal battery-full \
            "Carga completada"
        charged_notified=true
    fi

    # ── Discharge-only checks: power-save mode + low-battery steps ────────────
    # Prevención: mientras carga (o está llena) no se avisa ni de modo ahorro
    # ni de batería baja.
    near_threshold=false
    if [[ "$status" == "Discharging" ]]; then
        refresh_power_save_threshold

        if [[ "$powersave_notified" == false ]] \
                && (( capacity > 0 && capacity <= power_save_threshold )); then
            # Con los avisos apagados no hay nada que decidir: ni consulta ni reintentos.
            if [[ "$avisos" == true ]]; then ahorro_segun_ags; ags_ahorro=$?; else ags_ahorro=2; fi
            if (( ags_ahorro == 1 )); then
                ahorro_pendiente=true   # AGS vivo y sin ahorro: no avisar ni latchear
            else
                powersave_notified=true
                send_notif bateria.modo-ahorro normal power-profile-power-saver-symbolic \
                    "Modo ahorro de energía activado" \
                    "Batería ${capacity}% (umbral: ${power_save_threshold}%)"
            fi
        elif (( capacity > power_save_threshold )); then
            powersave_notified=false
        fi

        get_time_label Discharging
        for thr in "${LOW_THRESHOLDS[@]}"; do
            if (( capacity <= thr )) && [[ -z "${notified[$thr]}" ]]; then
                notified[$thr]=1
                threshold_urgency "$thr"  # [C]
                send_notif bateria.baja "$urgency" "$icon" \
                    "Batería ${capacity}%" \
                    "Tiempo restante ~${time_label}"
            fi
        done

        # Within 10 points of the power-save threshold (or already under any
        # low-battery threshold) → keep the finer poll interval for accuracy.
        (( capacity <= power_save_threshold + 10 )) && near_threshold=true

        if (( capacity <= APAGADO_TECHO )); then
            near_threshold=true
            leer_apagado
            if [[ "$apagado_lanzado" == false ]] && (( apagado_pct > 0 && capacity <= apagado_pct )); then
                apagado_lanzado=true
                # setsid: la cuenta atrás no puede morir con este monitor (un pkill
                # del monitor durante esos segundos no debe cancelar el apagado).
                setsid -f "$APAGADO_SCRIPT" "$capacity" "$apagado_accion" >/dev/null 2>&1
            fi
        fi
    fi

    [[ "$ahorro_pendiente" == true ]] || reintentos_ahorro=0
    prev_status=$status
}

# ── Modo degradado: el sondeo adaptativo de siempre ──────────────────────────
# Solo se llega aquí sin udevadm o si su stream se cierra. No retorna.
poll_loop() {
    while :; do
        check_battery
        if [[ "$status" == "Discharging" ]]; then
            if [[ "$near_threshold" == true ]]; then
                esperar_alineado "$POLL_ACTIVE"
            else
                esperar_alineado "$POLL_IDLE"
            fi
        else
            esperar_alineado "$POLL_CHARGING"
        fi
    done
}

# Espera hasta la próxima comprobación forzosa, según lo cerca que ande de un
# umbral. Es la red de seguridad, no el mecanismo: ver cabecera.
# Deja el valor en el global $espera en vez de imprimirlo: un `$(...)` aquí sería
# un fork por vuelta del bucle, y este script no forkea salvo para notificar.
safety_wait() {
    if [[ "$status" == "Discharging" ]]; then
        # A pocos puntos del apagado preventivo quedan minutos de batería: tres
        # minutos de red serían demasiados si el driver se salta un uevent.
        if (( apagado_pct > 0 && capacity <= apagado_pct + 5 )); then espera=$SAFETY_CRITICO
        elif [[ "$near_threshold" == true ]]; then espera=$SAFETY_ACTIVE
        else espera=$SAFETY_IDLE; fi
    else
        espera=$SAFETY_CHARGING
    fi
    # Al múltiplo siguiente del plazo, no al plazo contado desde ahora: así la red
    # de seguridad despierta a la vez que los demás monitores (lib/espera.sh).
    segundos_hasta_alineado "$espera"
    espera=$espera_alineada
}

command -v udevadm >/dev/null 2>&1 || poll_loop

# Foto inicial: fija $prev_status (que estrena vacío, así que esta pasada no
# notifica ninguna transición) y de paso deja $near_threshold para el primer
# timeout. Sin esto el primer `read` esperaría con los valores de fábrica.
check_battery

# ── Bucle por eventos ─────────────────────────────────────────────────────────
# `read` marca el timeout con un código >128; cualquier otro no-cero es fin del
# stream de udevadm → se degrada a sondeo. `pendiente` distingue los dos motivos
# por los que podemos estar esperando: recoger el resto de una ráfaga (ventana
# corta, y al vencer se comprueba) o la red de seguridad (ventana larga).
pendiente=0
while :; do
    if (( pendiente )); then
        espera=$COALESCE_SECS
    elif [[ "$ahorro_pendiente" == true ]] && (( reintentos_ahorro < AHORRO_REINTENTOS )); then
        espera=$AHORRO_REINTENTO_SECS
        (( reintentos_ahorro++ ))
    else
        safety_wait
    fi
    IFS= read -r -t "$espera" line; rc=$?
    if (( rc == 0 )); then
        # Solo la línea de cabecera del evento cuenta como "algo se movió": no
        # hace falta --property ni parsear nada, porque el dato bueno se relee de
        # sysfs igualmente. El patrón lleva los dos espacios y el corchete
        # (`UDEV  [123.456] change …`) para no comerse la BANDERA de arranque que
        # udevadm imprime — «UDEV - the event which udev sends out…» también
        # empieza por UDEV, y con `UDEV*` disparaba una comprobación de más en
        # cada arranque.
        [[ "$line" == "UDEV  ["* ]] && pendiente=1
        continue
    fi
    (( rc > 128 )) || break   # stream cerrado
    pendiente=0
    check_battery
done < <(udevadm monitor --udev --subsystem-match=power_supply 2>/dev/null)

# Solo se sale del bucle si udevadm murió: seguir avisando importa más que cómo.
poll_loop
