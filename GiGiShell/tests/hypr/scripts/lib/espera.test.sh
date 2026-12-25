#!/usr/bin/env bash
# lib/espera.sh: esperar hasta el próximo múltiplo del periodo, sin fork y en cualquier locale.
# shellcheck source=../../../../hypr/scripts/lib/espera.sh
source "$(dirname "$(readlink -f "$0")")/../../../../hypr/scripts/lib/espera.sh"
fallos=0
comprobar() { [[ "$2" == "$3" ]] || { echo "FALLO: $1: esperaba $2 y dio $3"; fallos=$((fallos + 1)); }; }

segundos_hasta_alineado 1
[[ $espera_alineada =~ ^[01]\.[0-9]{6}$ ]] || { echo "FALLO: formato para read -t: $espera_alineada"; fallos=$((fallos + 1)); }
inicio=${EPOCHREALTIME//[!0-9]/}
esperar_alineado 1
final=${EPOCHREALTIME//[!0-9]/}
(( final - inicio <= 1200000 )) || { echo "FALLO: esperó de más"; fallos=$((fallos + 1)); }
(( final % 1000000 < 200000 )) || { echo "FALLO: no despertó en el segundo redondo (.$(( final % 1000000 )))"; fallos=$((fallos + 1)); }

# Con un reloj fijo (al quitarle su magia, EPOCHREALTIME pasa a ser una variable corriente).
unset EPOCHREALTIME
EPOCHREALTIME=1700000007,250000   # locale con coma; 1700000007 % 60 = 27
segundos_hasta_alineado 60; comprobar "coma decimal" 32.750000 "$espera_alineada"
EPOCHREALTIME=1700000040.000000
segundos_hasta_alineado 60; comprobar "en punto espera un periodo entero" 60.000000 "$espera_alineada"
unset EPOCHREALTIME
segundos_hasta_alineado 10
[[ $espera_alineada =~ ^([1-9]|10)$ ]] || { echo "FALLO: sin EPOCHREALTIME: $espera_alineada"; fallos=$((fallos + 1)); }
(( fallos == 0 )) && echo "espera.sh: todo bien"
exit "$(( fallos > 0 ))"
