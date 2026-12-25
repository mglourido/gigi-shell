#!/usr/bin/env bash
# Pruebas de lib/usb-sucios.sh: bash tests/hypr/scripts/lib/usb-sucios.test.sh
# El UUID sale del propio pendrive y acaba siendo un nombre de fichero: hay que validarlo.
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
utilidades mkdir rm
falso lsblk "printf '%s\n' \"\$(< '$T/uuid')\""
DIR=$RUN/gigishell-usb-sucios
usar() {   # $1 = UUID que devuelve lsblk, $2 = función
    printf '%s' "$1" > "$T/uuid"
    aislado "$BASH_REAL" -c 'source "$HOME/.config/hypr/scripts/lib/usb-sucios.sh"; "$1" /dev/sdz1' _ "$2"
}

usar 'ABCD-1234' usb_marcar_sucio
[[ -f $DIR/ABCD-1234 ]] || fallo "marca con el UUID como nombre"
usar 'ABCD-1234' usb_desmarcar_sucio
[[ ! -e $DIR/ABCD-1234 ]] || fallo "desmarca"

: > "$RUN/victima"
for malo in '../victima' 'a/b' '$(touch x)' '' $'uno\ndos'; do
    usar "$malo" usb_marcar_sucio || fallo "nunca tumba al que llama: $malo"
    usar "$malo" usb_desmarcar_sucio || fallo "nunca tumba al que llama: $malo"
done
[[ -e $RUN/victima ]] || fallo "un UUID con ../ no sale de la carpeta"
compgen -G "$DIR/*" > /dev/null && fallo "un UUID no válido no crea marcas"
fin
