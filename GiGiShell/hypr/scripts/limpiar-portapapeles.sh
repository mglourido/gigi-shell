#!/usr/bin/env bash
#
# Limpia la selección activa de Wayland y el historial persistente de cliphist.
# AGS lo invoca directamente y Hyprland usa `al-iniciar`, que respeta la
# preferencia limpiezaPortapapelesAlIniciar del archivo gigishell/preferences.json de la sesión.

set -u

scripts="$(dirname -- "${BASH_SOURCE[0]}")"
# shellcheck source=lib/portapapeles.sh
source "$scripts/lib/portapapeles.sh" || exit 1

limpiar_portapapeles() {
    local estado=0

    # Primero retiramos la selección activa. Si el watcher llegara a observar el
    # cambio, el wipe posterior garantiza que no quede una entrada vacía residual.
    if command -v wl-copy >/dev/null 2>&1; then
        wl-copy --clear || estado=1
    else
        printf 'No se encontró wl-copy; no se pudo vaciar la selección activa.\n' >&2
        estado=1
    fi

    if command -v cliphist >/dev/null 2>&1; then
        cliphist wipe || estado=1
    else
        printf 'No se encontró cliphist; no se pudo borrar el historial.\n' >&2
        estado=1
    fi

    return "$estado"
}

case "${1:-}" in
    limpiar)
        limpiar_portapapeles
        ;;
    al-iniciar)
        preferencia_portapapeles_es limpiezaPortapapelesAlIniciar true || exit 0
        limpiar_portapapeles
        ;;
    *)
        printf 'Uso: %s {limpiar|al-iniciar}\n' "$0" >&2
        exit 2
        ;;
esac
