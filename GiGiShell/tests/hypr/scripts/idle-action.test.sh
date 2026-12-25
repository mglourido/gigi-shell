#!/usr/bin/env bash
# idle-action.sh: qué veta Wake up y, sobre todo, que ante cualquier duda la acción SE EJECUTA.
# (El veto de la suspensión falsa y los modos de hibernación ya los cubren
# tests/ags/servicios/energia/{suspensionFalsa,hibernacion}.test.ts.)
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat date dirname readlink jq
anotar systemctl hyprctl
copiar idle-action.sh
printf '#!%s\necho bloquear >> %q\n' "$BASH_REAL" "$REG" > "$T/guion/bloquear.sh"; chmod +x "$T/guion/bloquear.sh"
CFG=$CASA/.config/gigishell

hacer() { limpiar_registro; aislado "$COPIA" "$1" >/dev/null 2>&1; registro; }
# wakeup <json> (vacío = sin fichero)
wakeup() {
    rm -f "${CFG:?}/wakeup.json" "${CFG:?}/idle-suspend-vetado"
    [[ -z "$1" ]] || printf '%s' "$1" > "$CFG/wakeup.json"
}
ejecuta_todo() {
    contiene "$1: suspende" '^systemctl suspend$' "$(hacer suspend)"
    contiene "$1: apaga la pantalla" 'dpms' "$(hacer dpms-off)"
    igual "$1: bloquea" bloquear "$(hacer lock)"
}
VIVO=$$

wakeup ""; ejecuta_todo "sin Wake up"
wakeup '{roto';                                                          ejecuta_todo "JSON roto"
wakeup "{\"active\":false,\"screen\":true,\"pid\":$VIVO}";               ejecuta_todo "inactivo"
wakeup "{\"active\":true,\"until\":1000,\"screen\":true,\"pid\":$VIVO}"; ejecuta_todo "plazo vencido"
wakeup '{"active":true,"until":null,"screen":true,"pid":999999999}';     ejecuta_todo "AGS muerto"
wakeup '{"active":true,"until":null,"screen":true}';                     ejecuta_todo "sin pid"
wakeup '{"active":true,"until":null,"screen":true,"pid":0}';             ejecuta_todo "pid 0"

wakeup "{\"active\":true,\"until\":null,\"screen\":false,\"pid\":$VIVO}"
igual "Wake up: no suspende" "" "$(hacer suspend)"
contiene "el veto deja el aviso para AGS" '^[0-9]+$' "$(cat "$CFG/idle-suspend-vetado" 2>/dev/null)"
igual "Wake up: tampoco hiberna" "" "$(hacer hibernate)"
contiene "Wake up sin Pantalla: la pantalla se apaga" 'dpms' "$(hacer dpms-off)"
igual "Wake up sin Pantalla: bloquea" bloquear "$(hacer lock)"

wakeup "{\"active\":true,\"until\":9999999999,\"screen\":true,\"pid\":$VIVO}"
igual "Wake up + Pantalla: no apaga" "" "$(hacer dpms-off)"
igual "Wake up + Pantalla: no bloquea" "" "$(hacer lock)"
igual "Wake up + Pantalla: no suspende" "" "$(hacer suspend)"
# Encender no se veta nunca, y va en TABLA: con una cadena el dispatcher es un toggle.
igual "dpms-on" "hyprctl dispatch hl.dsp.dpms({ action = 'on' })" "$(hacer dpms-on)"
wakeup ""
igual "dpms-off" "hyprctl dispatch hl.dsp.dpms({ action = 'off' })" "$(hacer dpms-off)"
igual "hibernate sin veto" "systemctl hibernate" "$(hacer hibernate)"

# Sin jq no se puede leer nada: se suspende.
wakeup "{\"active\":true,\"until\":null,\"pid\":$VIVO}"; rm -f "${BIN:?}/jq"
contiene "sin jq: suspende" '^systemctl suspend$' "$(hacer suspend)"
limpiar_registro; aislado "$COPIA" otra-cosa >/dev/null 2>&1; rc=$?
igual "acción desconocida" "2 " "$rc $(registro)"
fin
