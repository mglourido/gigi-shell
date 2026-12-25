#!/usr/bin/env bash
# gigishell-teclado-fn: el estado sale de los ficheros y del parámetro de hid_apple.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/teclado
utilidades cat rm chmod ls grep
copiar gigishell-teclado-fn.sh '/etc/modprobe.d' "$T/modprobe.d" '/etc/tmpfiles.d' "$T/tmpfiles.d" \
    '/sys/module/hid_apple' "$T/hid_apple"
mkdir -p "$T/modprobe.d" "$T/tmpfiles.d"
PARAM=$T/hid_apple/parameters/fnmode
correr() { SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }

correr status
igual "sin módulo" sin-driver "$SALIDA"
correr estandar
igual "sin el módulo cargado se guarda igual" "0 estandar" "$rc $SALIDA"
contiene "modprobe.d" '^options hid_apple fnmode=2$' "$(cat "$T/modprobe.d/gigishell-teclado-fn.conf")"
contiene "tmpfiles.d, para el módulo cargado desde el initramfs" "^w $PARAM - - - - 2\$" \
    "$(cat "$T/tmpfiles.d/gigishell-teclado-fn.conf")"
mkdir -p "${PARAM%/*}"; echo 3 > "$PARAM"
correr estandar
igual "surte efecto al momento" 2 "$(cat "$PARAM")"
correr multimedia
igual "multimedia" "0 multimedia 3 0" "$rc $SALIDA $(cat "$PARAM") $(ls "$T/modprobe.d" "$T/tmpfiles.d" 2>/dev/null | grep -c conf)"
correr otra
igual "verbo desconocido" 2 "$rc"
fin
