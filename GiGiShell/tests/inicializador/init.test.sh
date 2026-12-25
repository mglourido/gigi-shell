#!/usr/bin/env bash
# init.sh: qué estado de hardware repone al entrar a partir de los JSON de AGS.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/inicializador
utilidades jq awk
falso sleep ':'
anotar brightnessctl nmcli bluetoothctl
falso wpctl "[[ \$1 == get-volume ]] && exit 0; echo \"wpctl \$*\" >> '$REG'"

mkdir -p "$T/backlight/panel"
copiar init.sh '/sys/class/backlight/*' "$T/backlight/*"
CONF=$CASA/.config/gigishell
# estado [display] [system_state] [preferences]: cadena vacía = fichero ausente.
estado() {
    rm -f "${CONF:?}"/*.json; limpiar_registro
    [[ -z "${1:-}" ]] || printf '%s' "$1" > "$CONF/display.json"
    [[ -z "${2:-}" ]] || printf '%s' "$2" > "$CONF/system_state.json"
    [[ -z "${3:-}" ]] || printf '%s' "$3" > "$CONF/preferences.json"
    aislado "$COPIA" 2>"$T/err"
}

estado
contiene "sin ficheros: brillo por defecto" '^brightnessctl -c backlight .*s 50%$' "$(registro)"
contiene "sin ficheros: wifi encendido" '^nmcli radio wifi on$' "$(registro)"
contiene "sin ficheros: bluetooth encendido" '^bluetoothctl power on$' "$(registro)"
contiene "sin ficheros: volumen por defecto" '^wpctl set-volume @DEFAULT_AUDIO_SINK@ 50%$' "$(registro)"

# `false` guardado es una decisión, no una clave ausente.
estado '' '{"wifi":false,"bluetooth":false,"volume":0}'
contiene "el wifi apagado sigue apagado" '^nmcli radio wifi off$' "$(registro)"
contiene "el bluetooth apagado sigue apagado" '^bluetoothctl power off$' "$(registro)"
contiene "volumen 0 no cae al valor por defecto" '^wpctl set-volume @DEFAULT_AUDIO_SINK@ 0%$' "$(registro)"

estado '' '{"wifi":true,"bluetooth":false,"volume":0.335}' \
    '{"startupBluetoothOff":false,"startupVolumeMuted":true,"startupMicMuted":true}'
contiene "la preferencia de Bluetooth manda sobre el estado" '^bluetoothctl power on$' "$(registro)"
contiene "volumen redondeado" 'set-volume @DEFAULT_AUDIO_SINK@ 34%$' "$(registro)"
contiene "silencio al iniciar" 'set-mute @DEFAULT_AUDIO_SINK@ 1$' "$(registro)"
contiene "micrófono silenciado al iniciar" 'set-mute @DEFAULT_AUDIO_SOURCE@ 1$' "$(registro)"

estado '{"brig' '{"wifi":' 'no es json'
contiene "JSON corruptos: se usan los valores por defecto" 's 50%$' "$(registro)"
contiene "JSON corruptos: el wifi no se apaga" '^nmcli radio wifi on$' "$(registro)"

# display.json guarda el brillo del SLIDER (atenuacion.ts): por encima del suelo es hardware
# reescalado y por debajo el hardware va al mínimo. Escribirlo tal cual lo subía en cada arranque.
brillo() { estado "{\"brightness\":$1}"; grep -o 's [0-9]*%' "$REG"; }
igual "tope" "s 100%" "$(brillo 1)"
igual "mitad de la zona de hardware" "s 50%" "$(brillo 0.675)"
igual "en el suelo" "s 0%" "$(brillo 0.35)"
igual "en la zona de atenuación por software" "s 0%" "$(brillo 0.1)"
contiene "nunca apaga el panel: mínimo de brightnessctl" '^brightnessctl -c backlight -n2 s ' "$(registro)"
suelo() { sed -n "s/^$1\([0-9.]*\).*/\1/p" "$2"; }
igual "DIM_FLOOR igual que en atenuacion.ts" \
    "$(suelo 'export const DIM_FLOOR = ' "$RAIZ/ags/servicios/pantalla/atenuacion.ts")" \
    "$(suelo 'DIM_FLOOR=' "$RAIZ/inicializador/init.sh")"

rm -rf "${T:?}/backlight"
estado '{"brightness":0.5}'
no_contiene "sobremesa: no se llama a brightnessctl (encendería un LED)" 'brightnessctl' "$(registro)"
fin
