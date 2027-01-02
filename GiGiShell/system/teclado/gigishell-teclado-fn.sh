#!/usr/bin/env bash
# Configura la fila F1–F12 de hid_apple; detalles de uso y persistencia: docs/sistema/teclado.md.
# El fichero de modprobe.d es el interruptor persistente; el helper se instala root-owned.
set -uo pipefail

MODPROBE=/etc/modprobe.d/gigishell-teclado-fn.conf
TMPFILES=/etc/tmpfiles.d/gigishell-teclado-fn.conf
PARAM=/sys/module/hid_apple/parameters/fnmode

estado() {
    if [[ -f "$MODPROBE" ]]; then echo estandar
    elif [[ -e "$PARAM" ]]; then echo multimedia
    else echo sin-driver
    fi
}

# El parámetro se lee en cada pulsación, así que escribirlo surte efecto al momento sin
# desconectar el teclado. Sin el módulo cargado no hay nada que escribir y no es un error.
escribir_param() {
    [[ -e "$PARAM" ]] || return 0
    echo "$1" > "$PARAM" || { echo "error: no pude escribir $PARAM" >&2; return 1; }
}

case "${1:-}" in
    estandar)
        printf '%s\n' "# Generado por gigishell-teclado-fn (GiGiShell): F1–F12 como teclas de función." \
            "options hid_apple fnmode=2" > "$MODPROBE" \
            && printf '%s\n' "# Generado por gigishell-teclado-fn (GiGiShell). Ver $MODPROBE." \
            "w $PARAM - - - - 2" > "$TMPFILES" \
            && chmod 644 "$MODPROBE" "$TMPFILES" \
            || { echo "error: no pude guardar la configuración" >&2; exit 1; }
        escribir_param 2 || exit 1
        estado
        ;;
    multimedia)
        rm -f "$MODPROBE" "$TMPFILES" || { echo "error: no pude retirar la configuración" >&2; exit 1; }
        escribir_param 3 || exit 1
        estado
        ;;
    status)
        estado
        ;;
    *)
        echo "uso: gigishell-teclado-fn {estandar|multimedia|status}" >&2
        exit 2
        ;;
esac
