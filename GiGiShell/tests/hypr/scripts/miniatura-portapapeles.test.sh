#!/usr/bin/env bash
# Pruebas de miniatura-portapapeles.sh: bash tests/hypr/scripts/miniatura-portapapeles.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash cat
falso cliphist "read -r l; echo \"cliphist \$1 \${l%\$'\t'*}\" >> '$REG'"
falso magick "cat >/dev/null; echo \"magick \${@: -5}\" >> '$REG'"
mini() { limpiar_registro; aislado "$GUIONES/miniatura-portapapeles.sh" "$@"; }

mini cliphist:42 /x/sal.png 64
contiene "decodifica esa entrada" '^cliphist decode 42$' "$(registro)"
contiene "al tamaño pedido y a la salida de rofi" '64x64> -strip png:/x/sal\.png$' "$(registro)"
mini cliphist:42 /x/sal.png 9999; contiene "tope superior" '256x256>' "$(registro)"
mini cliphist:42 /x/sal.png 1; contiene "tope inferior" '16x16>' "$(registro)"
mini cliphist:42 /x/sal.png 'x; rm'; contiene "tamaño basura: 48" '48x48>' "$(registro)"

for mala in '/etc/passwd' 'cliphist:1 2' 'cliphist:$(x)' 'cliphist:' ''; do
    mini "$mala" /x/sal.png 64 && fallo "debe rechazar «$mala»"
    igual "«$mala»: no ejecuta nada" "" "$(registro)"
done
mini cliphist:1 '' 64 && fallo "sin salida debe fallar"
fin
