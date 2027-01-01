#!/usr/bin/env bash
# Pruebas de limpiar-portapapeles.sh: bash tests/hypr/scripts/limpiar-portapapeles.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash dirname jq
CONFIG="$CASA/config alternativa"
mkdir -p "$CONFIG/gigishell"
PREFS="$CONFIG/gigishell/preferences.json"
anotar wl-copy cliphist
correr() { limpiar_registro; aislado XDG_CONFIG_HOME="$CONFIG" "$GUIONES/limpiar-portapapeles.sh" "$@" 2>/dev/null; }

correr limpiar; igual "limpiar: código" 0 $?
igual "primero la selección y después el historial" $'wl-copy --clear\ncliphist wipe' "$(registro)"

# Al iniciar solo con un true explícito: borrar el historial no se puede deshacer.
for prefs in '{}' '{"limpiezaPortapapelesAlIniciar":false}' 'no es json' ''; do
    printf '%s' "$prefs" > "$PREFS"
    correr al-iniciar; igual "al-iniciar con «$prefs»: código" 0 $?
    igual "al-iniciar con «$prefs»: no borra" "" "$(registro)"
done
rm "$PREFS"; correr al-iniciar; igual "sin preferencias no borra" "" "$(registro)"
echo '{"limpiezaPortapapelesAlIniciar":true}' > "$PREFS"
correr al-iniciar; contiene "activada: borra" '^cliphist wipe$' "$(registro)"

falso wl-copy 'exit 1'
correr limpiar; igual "si falla un paso sale con error" 1 $?
contiene "pero borra el historial igual" '^cliphist wipe$' "$(registro)"
fin
