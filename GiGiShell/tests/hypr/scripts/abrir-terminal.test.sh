#!/usr/bin/env bash
# Pruebas de abrir-terminal.sh: bash tests/hypr/scripts/abrir-terminal.test.sh
# Contrato: SUPER+Q nunca se queda sin terminal.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash sh jq
anotar kitty otra-terminal
CONF=$CASA/.config/gigishell/apps-predeterminadas.json
abrir() { [[ $1 == - ]] && rm -f "$CONF" || printf '%s' "$1" > "$CONF"; limpiar_registro; aislado "$GUIONES/abrir-terminal.sh"; registro; }
de_reserva() { igual "$1: kitty" 'kitty ' "$(abrir "$2")"; }

igual "la elegida, con sus argumentos" 'otra-terminal --nueva ventana' \
    "$(abrir '{"terminal":{"comando":"otra-terminal --nueva ventana"}}')"
de_reserva "sin fichero" -
de_reserva "JSON roto" 'no es json'
de_reserva "sin terminal elegida" '{}'
de_reserva "desinstalada" '{"terminal":{"comando":"ya-no-esta --x"}}'
rm "$BIN/jq"
de_reserva "sin jq" '{"terminal":{"comando":"otra-terminal"}}'
fin
