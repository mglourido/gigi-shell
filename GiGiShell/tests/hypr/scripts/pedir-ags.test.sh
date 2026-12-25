#!/usr/bin/env bash
# Pruebas de pedir-ags.sh: bash tests/hypr/scripts/pedir-ags.test.sh
# Contrato: código 0 solo si AGS atendió; todo lo demás deja actuar a la reserva del llamador.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades sh timeout sleep
pedir() { falso ags "$1"; aislado "$GUIONES/pedir-ags.sh" suspend 2>/dev/null; }

r=$(pedir 'echo "atendido: $*"'); igual "atendido: código" 0 $?
igual "devuelve la respuesta y pasa los argumentos" "atendido: request suspend" "$r"
for caso in 'exit 1' 'echo "unknown request"' 'echo "error: se rompió"' ':'; do
    pedir "$caso" >/dev/null; igual "$caso" 1 $?
done
# AGS congelado: no puede esperar sin límite.
SECONDS=0
pedir 'exec sleep 30' >/dev/null; igual "congelado" 1 $?
(( SECONDS < 10 )) || fallo "vence en segundos, no en $SECONDS"
fin
