#!/usr/bin/env bash
# Pruebas de clipboard-history.sh: bash tests/hypr/scripts/clipboard-history.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash awk cat jq grep tr wc
PREFS=$CASA/.config/gigishell/preferences.json
anotar setsid pkill
falso pgrep 'exit 1'
falso wl-clip-persist 'exit 0'
falso wl-copy "c=\$(cat); echo \"wl-copy [\$c]\" >> '$REG'"
# decode como el de verdad: sin «<número><tab>» delante falla y no escribe nada.
falso cliphist "
case \$1 in
    list) cat '$T/lista' ;;
    decode) read -r l; [[ \$l =~ ^([0-9]+)\$'\t' ]] || exit 1; echo \"contenido-\${BASH_REMATCH[1]}\" ;;
    wipe) echo 'cliphist wipe' >> '$REG' ;;
esac"
falso rofi "cat > '$T/entradas'; printf '%s\n' \"\$(< '$T/eleccion')\"; [[ ! -e '$T/cancela' ]]"
pick() {   # $1 = lo que devuelve rofi
    printf '%s' "$1" > "$T/eleccion"
    limpiar_registro
    aislado "$GUIONES/clipboard-history.sh" picker
}

printf '%s\n' $'7\thola mundo' $'6\t[[ binary data 3 KiB png 10x10 ]]' $'5\tfile:///tmp/foto%20uno.png' \
    $'4\tfile://cliphist:6"%20".bashrc"%20"x.png' $'3\t/tmp/a" "b.png' $'2\t/tmp/a\\b.png' $'1\tfile:///tmp/l%0Aotra.png' > "$T/lista"

pick $'7\t1 hola mundo'
igual "copia lo elegido" 'wl-copy [contenido-7]' "$(grep wl-copy "$REG")"

# rofi deja escribir algo que no está en la lista: el portapapeles no se toca.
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
igual "una entrada sigue siendo una fila" 7 "$(tr -dc '\n' < "$T/entradas" | wc -c)"

# Lo que sigue a un NUL, rofi lo lee como opciones de la fila (entre ellas, el icono).
printf '7\thola\0icon\037thumbnail://cliphist:1" "x\n' > "$T/lista"
pick $'7\t1 hola'
igual "un texto copiado no puede añadir opciones a su fila" 0 "$(tr -dc '\0' < "$T/entradas" | wc -c)"

# ── Preferencia ──────────────────────────────────────────────────────────────
echo '{"clipboardHistory":false}' > "$PREFS"
pick $'7\t1 hola mundo'; no_contiene "apagado: ni selector ni copia" 'wl-copy' "$(registro)"
limpiar_registro; aislado "$GUIONES/clipboard-history.sh" start
no_contiene "apagado: no arranca el vigilante" 'setsid' "$(registro)"
for prefs in '{"clipboardHistory":true}' '{}' 'no es json'; do
    echo "$prefs" > "$PREFS"
    limpiar_registro; aislado "$GUIONES/clipboard-history.sh" start
    contiene "arranca con $prefs" '^setsid --fork wl-paste --watch cliphist store -max-items [0-9]+$' "$(registro)"
done

# persistir no depende de la preferencia de historial.
echo '{"clipboardHistory":false}' > "$PREFS"
limpiar_registro; aislado "$GUIONES/clipboard-history.sh" persistir
contiene "persistir con el historial apagado" '^setsid --fork wl-clip-persist --clipboard regular$' "$(registro)"

limpiar_registro; aislado "$GUIONES/clipboard-history.sh" stop
contiene "stop borra el historial" '^cliphist wipe$' "$(registro)"
fin
