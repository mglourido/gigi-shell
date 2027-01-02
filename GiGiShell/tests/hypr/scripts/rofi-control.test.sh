#!/usr/bin/env bash
# Patrones de selector, alcance por usuario y relevo del proceso/pidfile de Rofi.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash cat env grep rm timeout

falso pgrep '
printf "pgrep %s\n" "$*" >> "$REG"
if [[ "$*" == "-u $UID -f "* ]]; then
    [[ -e "$T/rofi" ]] && exit 0 || exit 1
elif [[ "$*" == "-u $UID -x rofi" ]]; then
    [[ -e "$T/rofi" ]] || exit 1
    if [[ ${DESAPARECE_EN:-0} =~ ^[1-9][0-9]*$ ]]; then
        vueltas=0
        [[ ! -f "$T/vueltas" ]] || read -r vueltas < "$T/vueltas"
        vueltas=$((vueltas + 1))
        echo "$vueltas" > "$T/vueltas"
        if (( vueltas >= DESAPARECE_EN )); then rm -f "$T/rofi"; exit 1; fi
    fi
    exit 0
fi
exit 1'
falso pkill '
printf "pkill %s\n" "$*" >> "$REG"
[[ ${FALLA_PKILL:-0} != 1 ]] || exit 1
if [[ "$*" == "-u $UID -x rofi" && ${MANTENER:-0} != 1 ]]; then rm -f "$T/rofi"; fi
exit 0'
falso sleep 'printf "sleep %s\n" "$1" >> "$REG"'

correr() {
    limpiar_registro
    aislado T="$T" REG="$REG" "$@" "$BASH_REAL" -c 'source "$1"; shift; "$@"' \
        x "$GUIONES/rofi-control.sh" "${ARGS[@]}" > "$T/salida" 2>&1
    rc=$?
    SALIDA=$(< "$T/salida")
}
ARGS=()

ARGS=(patron_selector_rofi apps); correr
igual "patrón del selector de apps" '^([^ ]*/)?rofi -show drun( |$)' "$SALIDA"
ARGS=(patron_selector_rofi portapapeles); correr
igual "patrón del historial" '^([^ ]*/)?rofi -dmenu -display-columns 2( |$)' "$SALIDA"
ARGS=(patron_selector_rofi emojis); correr
igual "patrón del selector de emojis" '^([^ ]*/)?rofi .*emoji-grid\.rasi("? |"?$)' "$SALIDA"
ARGS=(patron_selector_rofi desconocido); correr
igual "un selector desconocido se rechaza" 2 "$rc"

: > "$T/rofi"
ARGS=(selector_rofi_abierto apps); correr
igual "reconoce el selector propio abierto" 0 "$rc"
igual "consulta el patrón de apps bajo el usuario actual" \
    "pgrep -u $UID -f ^([^ ]*/)?rofi -show drun( |$)" "$(registro)"

ARGS=(cerrar_selector_rofi emojis); correr
igual "cerrar termina el proceso con el patrón del selector" 0 "$rc"
igual "cierra solo el selector de emojis del usuario actual" \
    "pkill -u $UID -f ^([^ ]*/)?rofi .*emoji-grid\\.rasi(\"? |\"?$)" "$(registro)"

limpiar_registro
ARGS=(alternar_selector_rofi portapapeles); correr FALLA_PKILL=1
igual "alternar tolera que Rofi termine entre consulta y cierre" 0 "$rc"
veces "consulta antes de cerrar" 1 '^pgrep ' "$(registro)"
veces "intenta un solo cierre" 1 '^pkill ' "$(registro)"

rm -f "$T/rofi"
ARGS=(alternar_selector_rofi apps); correr
igual "alternar devuelve 1 si no hay selector que cerrar" 1 "$rc"
no_contiene "no mata si la consulta dice que está cerrado" '^pkill ' "$(registro)"

ARGS=(relevar_rofi); correr
igual "relevar no falla si no hay ningún Rofi" 0 "$rc"
no_contiene "no manda señales si no hay proceso" '^pkill ' "$(registro)"

: > "$T/rofi"
ARGS=(relevar_rofi); correr MANTENER=1 DESAPARECE_EN=3
igual "espera a que se libere el pidfile" 0 "$rc"
igual "solo espera mientras Rofi sigue vivo" $'sleep 0.05' "$(grep '^sleep ' <<< "$(registro)")"

: > "$T/rofi"
ARGS=(relevar_rofi); correr MANTENER=1
igual "el relevo falla si Rofi no libera el pidfile" 1 "$rc"
veces "limita la espera a veinte intentos" 20 '^sleep 0\.05$' "$(registro)"

SALIDA=$(aislado T="$T" REG="$REG" "$GUIONES/rofi-control.sh" comando-invalido 2>&1)
rc=$?
igual "el CLI rechaza comandos desconocidos" 2 "$rc"

fin
