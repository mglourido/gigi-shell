#!/usr/bin/env bash
# gigishell-teclado-fn — fila F1–F12 como teclas de función o como teclas multimedia.
#
# ESTE FICHERO SE INSTALA ROOT-OWNED en /usr/local/bin/gigishell-teclado-fn (install.sh, paso
# `sistema`). NO se symlinkea: corre como root vía /etc/sudoers.d/gigishell-teclado-fn, y apuntar a
# un script escribible por el usuario sería una escalada (misma regla que el helper de la cámara;
# ver system/CLAUDE.md).
#
# POR QUÉ HACE FALTA: muchos teclados baratos con controlador SONiX (p. ej. el Calibur V2 PRO) se
# presentan con el ID USB de un teclado de Apple (05ac:0250) y los coge el driver `hid_apple`. Su
# `fnmode` por defecto es 3 («auto»), que trata como no-Apple solo los nombres de una lista fija
# del kernel; el resto queda en modo 1: F1–F12 mandan brillo/volumen/multimedia y las teclas F
# de verdad solo salen con Fn. Ni Hyprland ni XKB pueden arreglarlo: el keycode ya llega cambiado.
# `fnmode=2` lo invierte: F1–F12 normales y Fn + F para las funciones especiales.
#
# Uso:  gigishell-teclado-fn {estandar|multimedia|status}
#   estandar    fnmode=2 ahora y en cada arranque.
#   multimedia  vuelve al comportamiento del kernel (fnmode=3) y retira la configuración.
#   status      "estandar", "multimedia" o "sin-driver". NO necesita root (ficheros world-readable).
#
# PERSISTENCIA, DOS PIEZAS Y LAS DOS HACEN FALTA:
#   - modprobe.d: vale cuando el módulo se carga DESPUÉS de montar la raíz.
#   - tmpfiles.d: con el hook `keyboard` de mkinitcpio, hid_apple suele cargarse desde el
#     initramfs, que lleva la copia de /etc/modprobe.d de cuando se generó: el modprobe.d nuevo
#     no se aplicaría hasta regenerarlo. systemd-tmpfiles escribe el parámetro en sysfs al
#     arrancar (`w` se salta la ruta si el módulo aún no está, y entonces cubre modprobe.d).
# La PRESENCIA del fichero de modprobe.d es el interruptor (como la regla de la cámara): se puede
# deshacer desde un TTY con `rm` sin depender de la UI.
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
