#!/usr/bin/env bash
# Identidad de los selectores y relevo del proceso que tiene el pidfile de Rofi.

patron_selector_rofi() {
    case "$1" in
        apps) printf '%s\n' '^([^ ]*/)?rofi -show drun( |$)' ;;
        portapapeles) printf '%s\n' '^([^ ]*/)?rofi -dmenu -display-columns 2( |$)' ;;
        emojis) printf '%s\n' '^([^ ]*/)?rofi .*emoji-grid\.rasi("? |"?$)' ;;
        *) return 2 ;;
    esac
}

selector_rofi_abierto() {
    local patron
    patron=$(patron_selector_rofi "$1") || return
    pgrep -f "$patron" >/dev/null
}

cerrar_selector_rofi() {
    local patron
    patron=$(patron_selector_rofi "$1") || return
    pkill -f "$patron"
}

alternar_selector_rofi() {
    selector_rofi_abierto "$1" || return 1
    cerrar_selector_rofi "$1" || true
}

relevar_rofi() {
    pgrep -x rofi >/dev/null || return 0
    pkill -x rofi || true
    # El siguiente selector debe esperar a que el anterior libere el pidfile.
    local intento
    for intento in {1..20}; do
        pgrep -x rofi >/dev/null || return 0
        sleep 0.05
    done
    ! pgrep -x rofi >/dev/null
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    case "${1:-}" in
        abierto) selector_rofi_abierto "${2:-}" ;;
        cerrar) cerrar_selector_rofi "${2:-}" ;;
        alternar) alternar_selector_rofi "${2:-}" ;;
        relevar) relevar_rofi ;;
        *) exit 2 ;;
    esac
fi
