#!/usr/bin/env bash
# Monitoriza desconexión, reconexión y portal cautivo. Distingue hardware ausente
# de NetworkManager aún no listo; contratos y desenlaces en
# docs/hyprland-modulos/monitores/wifi.md.
WAIT_SECS=30

NOTIF_APP="Red"
# shellcheck source=lib/notif.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la IDENTIDAD del aviso (deja de poder configurarse por
    # separado en Ajustes > Notificaciones > Sistema), pero NO el aviso: eso sería peor.
    notificar() {
        shift
        local -a _a=(); [[ -n "${NOTIF_APP:-}" ]] && _a=(-a "$NOTIF_APP")
        notify-send -h string:x-gigishell-source:system "${_a[@]}" "$@"
    }
fi

wifi_hardware_present() {
    local d
    for d in /sys/class/net/*/wireless; do
        [[ -d "$d" ]] && return 0
    done
    return 1   # sin coincidencias el glob queda literal → -d falla → no hay wifi
}

find_iface() {
    nmcli -t -f DEVICE,TYPE device 2>/dev/null | awk -F: '$2=="wifi"{print $1; exit}'
}

IFACE=$(find_iface)
if [[ -z "$IFACE" ]]; then
    wifi_hardware_present || exit 0        # (2) sin antena: silencio, es lo correcto
    for (( i = 0; i < WAIT_SECS; i++ )); do   # (3) hay antena: dale margen a NM
        sleep 1
        IFACE=$(find_iface)
        [[ -n "$IFACE" ]] && break
    done
fi
if [[ -z "$IFACE" ]]; then
    notificar wifi.sin-interfaz -u critical "wifi-monitor" \
        "Hay hardware WiFi pero NetworkManager no publicó ninguna interfaz en ${WAIT_SECS}s. Saliendo." -t 10000
    exit 0
fi

was_connected=true    # asumimos conectado al arrancar — evita un falso "reconectado" en el boot
portal_notified=false

# Perfil de conexión activo en la interfaz — para NM suele coincidir con el
# SSID en redes WiFi auto-creadas. Sin escaneo, sin forks extra (una sola
# consulta D-Bus vía nmcli, y solo cuando ocurre una reconexión real).
get_ssid() {
    nmcli -g GENERAL.CONNECTION device show "$IFACE" 2>/dev/null
}

notify_disconnected() {
    notificar wifi.desconectado -u critical "WiFi desconectado" "Se perdió la conexión en $IFACE" -t 0
}

notify_reconnected() {
    notificar wifi.reconectado -u normal "WiFi reconectado" "Red: $(get_ssid)" -t 8000
}

notify_portal() {
    notificar wifi.portal-cautivo -u critical "Portal cautivo detectado" \
        "Abre el navegador para iniciar sesión y acceder a internet" -t 0
}

# El evento global puede venir del cable; consulta IP4-CONNECTIVITY de $IFACE.
check_portal() {
    local row state conn
    row=$(nmcli -t -f DEVICE,STATE,IP4-CONNECTIVITY device status 2>/dev/null \
        | awk -F: -v d="$IFACE" '$1==d{print $2":"$3}')
    state=${row%%:*}
    conn=${row##*:}
    if [[ "$state" == "connected" && "$conn" == "portal" ]]; then
        if [[ "$portal_notified" == false ]]; then
            notify_portal
            portal_notified=true
        fi
    else
        portal_notified=false
    fi
}

# Reintenta si `nmcli monitor` muere (p.ej. NetworkManager se reinicia) en
# vez de dejar el daemon colgado para siempre.
while true; do
    while IFS= read -r line; do
        case "$line" in
            "$IFACE: connected")
                if [[ "$was_connected" == false ]]; then
                    notify_reconnected
                    was_connected=true
                fi
                check_portal  # por si el portal ya está activo justo al reconectar
                ;;
            "$IFACE: disconnected")
                if [[ "$was_connected" == true ]]; then
                    notify_disconnected
                    was_connected=false
                fi
                portal_notified=false
                ;;
            "Connectivity is now "*)
                check_portal
                ;;
        esac
    # Los patrones son tokens ingleses fijos de nmcli; los avisos siguen en español.
    done < <(LC_ALL=C nmcli monitor)
    sleep 2
done
