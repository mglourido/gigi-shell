#!/usr/bin/env bash
# gigishell-hibernacion (root): retardo en el drop-in de systemd y disponibilidad según logind.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/hibernacion
utilidades sed tail mkdir install mktemp rm chmod mv cat dirname
DROPIN=$T/sleep.conf.d/99-gigishell-hibernacion.conf
copiar gigishell-hibernacion.sh '/etc/systemd/sleep.conf.d' "$T/sleep.conf.d"
logind() { falso busctl "echo '$1'"; }
correr() { SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }
de() { sed -n "s/^$1=//p" <<< "$SALIDA"; }

correr retardo 900
igual "escribe el retardo" "0 HibernateDelaySec=900" "$rc $(grep Delay "$DROPIN")"
logind 's "yes"'; correr estado
igual "disponible" "si 900" "$(de disponible) $(de retardo)"
for par in 'na:no sin-swap-o-sin-resume' 'no:no prohibido-por-politica' 'challenge:si ' \
    'inhibitor-blocked:si ' 'otra-cosa:no logind-no-responde'; do
    logind "s \"${par%%:*}\""; correr estado
    igual "logind dice ${par%%:*}" "${par#*:}" "$(de disponible) $(de motivo)"
done
rm "$BIN/busctl"; correr estado
igual "sin busctl" "0 no" "$rc $(de disponible)"

for malo in '' '-1' '08' '1.5' '86401' '900;id' '999999999999999999999'; do
    correr retardo "$malo"
    igual "retardo rechazado: «$malo»" "2 HibernateDelaySec=900" "$rc $(grep Delay "$DROPIN")"
done
correr retardo 0
[[ ! -e $DROPIN ]] || fallo "0 retira el drop-in"
correr estado
igual "sin drop-in" 0 "$(de retardo)"
fin
