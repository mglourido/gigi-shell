#!/usr/bin/env bash
# Pruebas de lib/firmas.sh: bash tests/hypr/scripts/lib/firmas.test.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
utilidades bash jq mktemp cat rm sleep
SEC=$CASA/.config/gigishell/security.json
LIBR='source "$HOME/.config/hypr/scripts/lib/firmas.sh"'
activa() { aislado "$BASH_REAL" -c "$LIBR; firmas_auto_activa"; }

activa || fallo "sin fichero: activado"
for si in '{}' '{"clamavAutoUpdate":true}' 'roto'; do
    echo "$si" > "$SEC"; activa || fallo "activado con $si"
done
echo '{"clamavAutoUpdate":false}' > "$SEC"
activa && fallo "un false guardado apaga de verdad"

# El botón: solo actualiza si se pulsa, y nunca se queda esperando para siempre.
printf '#!%s\necho actualizar >> %q\n' "$BASH_REAL" "$REG" > "$T/actualizar"; chmod +x "$T/actualizar"
aviso() {   # $1 = cuerpo del notify-send falso
    falso notify-send "$1"
    limpiar_registro
    TOPE=10 aislado FIRMAS_SCRIPT="$T/actualizar" FIRMAS_ESPERA_CLIC_S=1 "$BASH_REAL" -c \
        "$LIBR; notificar() { shift; notify-send \"\$@\"; }; firmas_aviso_con_boton x normal t c"
}
aviso 'echo update'; igual "al pulsar, actualiza" actualizar "$(registro)"
aviso ':';           igual "al cerrar, nada" "" "$(registro)"
aviso 'exec sleep 30'; igual "sin respuesta, vence el techo y sigue" 0 $?
igual "y no actualiza" "" "$(registro)"
fin
