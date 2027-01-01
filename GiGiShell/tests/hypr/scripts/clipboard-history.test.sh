#!/usr/bin/env bash
# Pruebas de clipboard-history.sh: bash tests/hypr/scripts/clipboard-history.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash awk cat cmp dirname jq grep mktemp rm tr wc
CONFIG="$CASA/config alternativa"
mkdir -p "$CONFIG/gigishell"
PREFS="$CONFIG/gigishell/preferences.json"
correr() { aislado XDG_CONFIG_HOME="$CONFIG" TMPDIR="$T" "$GUIONES/clipboard-history.sh" "$@"; }
anotar setsid pkill
falso pgrep 'exit 1'
falso wl-clip-persist 'exit 0'
falso wl-copy "cat > '$T/copiado'; c=\$(tr -d '\\0' < '$T/copiado'); echo \"wl-copy [\$c]\" >> '$REG'"
# decode como el de verdad: sin «<número><tab>» delante falla y no escribe nada.
falso cliphist "
case \$1 in
    list) cat '$T/lista' ;;
    decode)
        read -r l
        [[ \$l =~ ^([0-9]+)\$'\t' ]] || exit 1
        case \${BASH_REMATCH[1]} in
            8) printf 'parcial'; exit 1 ;;
            9) printf 'abc\\000xyz\\n\\n' ;;
            *) echo \"contenido-\${BASH_REMATCH[1]}\" ;;
        esac ;;
    wipe) echo 'cliphist wipe' >> '$REG' ;;
esac"
# Como el rofi real: con -no-custom y la lista vacía sale sin mostrar la ventana.
falso rofi "cat > '$T/entradas'; [[ \" \$* \" == *' -no-custom '* && ! -s '$T/entradas' ]] && exit 0; : > '$T/mostrado'; printf '%s\n' \"\$(< '$T/eleccion')\"; [[ ! -e '$T/cancela' ]]"
pick() {   # $1 = lo que devuelve rofi
    printf '%s' "$1" > "$T/eleccion"
    limpiar_registro
    correr picker
}

printf '%s\n' $'7\thola mundo' $'6\t[[ binary data 3 KiB png 10x10 ]]' $'5\tfile:///tmp/foto%20uno.png' \
    $'10\tfile:///tmp/El%20caf%C3%A9%2520.png' $'11\tfile:///tmp/a%00.png' \
    $'4\tfile://cliphist:6"%20".bashrc"%20"x.png' $'3\t/tmp/a" "b.png' $'2\t/tmp/a\\b.png' $'1\tfile:///tmp/l%0Aotra.png' > "$T/lista"

pick $'7\t1 hola mundo'
igual "copia lo elegido" 'wl-copy [contenido-7]' "$(grep wl-copy "$REG")"

pick $'8\tfalla la decodificación'
igual "decode fallido devuelve error" 1 "$?"
no_contiene "decode fallido no llama a wl-copy" 'wl-copy' "$(registro)"

pick $'9\tdatos binarios'
printf 'abc\000xyz\n\n' > "$T/esperado"
cmp -s "$T/esperado" "$T/copiado" || fallo "restaura los bytes exactos y los saltos finales"

# Si el selector devuelve algo ajeno a la lista, se conserva la selección activa.
pick 'texto que no existe'
no_contiene "lo tecleado a mano no vacía el portapapeles" 'wl-copy' "$(registro)"
: > "$T/cancela"; pick ''
no_contiene "cancelar no toca el portapapeles" 'wl-copy' "$(registro)"
rm "$T/cancela"

# ── Lista para rofi ──────────────────────────────────────────────────────────
entradas=$(tr '\0\037' '|>' < "$T/entradas")
contiene "imagen binaria con miniatura" '^6'$'\t''2\|icon>thumbnail://cliphist:6$' "$entradas"
contiene "ruta de imagen decodificada" 'thumbnail:///tmp/foto uno\.png$' "$entradas"
# rofi mete el nombre del icono en --preview-cmd SIN escapar y luego lo parte en argumentos: con
# una comilla, un texto copiado elegiría dónde escribe la miniatura.
iconos=$(grep -o 'thumbnail://.*' <<< "$entradas")
no_contiene "ningún icono lleva comillas ni barras invertidas" '["\\]' "$iconos"
contiene "la ruta UTF-8 se decodifica una sola vez" 'thumbnail:///tmp/El café%20\.png$' "$entradas"
no_contiene "una ruta con NUL no tiene icono" '^11.*thumbnail://' "$entradas"
igual "una entrada sigue siendo una fila" 9 "$(tr -dc '\n' < "$T/entradas" | wc -c)"

# Lo que sigue a un NUL, rofi lo lee como opciones de la fila (entre ellas, el icono).
printf '7\thola\0icon\037thumbnail://cliphist:1" "x\n' > "$T/lista"
pick $'7\t1 hola'
igual "un texto copiado no puede añadir opciones a su fila" 0 "$(tr -dc '\0' < "$T/entradas" | wc -c)"

: > "$T/lista"; rm -f "$T/mostrado"
pick ''
[[ -e $T/mostrado ]] || fallo "con el historial vacío el selector se abre igualmente"

# ── Preferencia ──────────────────────────────────────────────────────────────
echo '{"clipboardHistory":false}' > "$PREFS"
pick $'7\t1 hola mundo'; no_contiene "apagado: ni selector ni copia" 'wl-copy' "$(registro)"
limpiar_registro; correr start
no_contiene "apagado: no arranca el vigilante" 'setsid' "$(registro)"
for prefs in '{"clipboardHistory":true}' '{}' 'no es json'; do
    echo "$prefs" > "$PREFS"
    limpiar_registro; correr start
    contiene "arranca con $prefs" '^setsid --fork wl-paste --watch cliphist store -max-items [0-9]+$' "$(registro)"
done

# persistir no depende de la preferencia de historial.
echo '{"clipboardHistory":false}' > "$PREFS"
limpiar_registro; correr persistir
contiene "persistir con el historial apagado" '^setsid --fork wl-clip-persist --clipboard regular$' "$(registro)"

limpiar_registro; correr stop
no_contiene "stop conserva los otros selectores" '^pkill .*-x rofi$' "$(registro)"
contiene "stop cierra el selector del historial" '^pkill -u [0-9]+ -f .*rofi -dmenu -display-columns 2' "$(registro)"
contiene "stop borra el historial" '^cliphist wipe$' "$(registro)"
fin
