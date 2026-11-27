# shellcheck shell=bash
# lib/espera.sh — esperas periódicas ALINEADAS al reloj de pared, compartidas por
# los monitores que sondean. Se SOURCEA, no se ejecuta.
#
# Por qué alinear: cada monitor dormía su `sleep N` contado desde su propio
# arranque, así que cada uno despertaba la CPU en un instante distinto del minuto.
# Alineados a múltiplos de su periodo desde el epoch, todos los periodos que
# dividen a 60 (3, 10, 15, 30, 60…) caen JUNTOS en el segundo :00 de cada minuto,
# que es también cuando salta el tic compartido de AGS (servicios/sistema/reloj.ts).
# Una CPU que se despierta una vez para cinco trabajos gasta menos que cinco veces
# para uno: entre medias puede bajar a los estados de reposo profundos.
#
# Y sin `sleep`: la espera es un `read -t` builtin sobre un descriptor que nunca
# tiene datos, así que no cuesta un fork por vuelta.

# Pipe cuyo extremo de escritura retenemos nosotros mismos: nadie escribe en él y
# nunca llega EOF, así que `read -t` agota siempre el plazo.
exec {_fd_espera}<> <(:)

# segundos_hasta_alineado PERIODO → deja en $espera_alineada lo que falta hasta el
# próximo múltiplo de PERIODO, en segundos con seis decimales (entre 0,000001 y
# PERIODO). Global y no `echo`: llamarla con `$(…)` costaría el fork que esta
# librería existe para quitar.
#
# Con microsegundos y no segundos enteros: con `printf '%(%s)T'` la espera era
# entera y el despertar caía en :00 MÁS la fracción de segundo que llevara el
# proceso, distinta en cada monitor — justo el desfase que se quiere quitar.
# `EPOCHREALTIME` (bash ≥ 5) es una variable, no un proceso. Su separador decimal
# sigue el locale («,» en es_ES), así que se quitan todos los no-dígitos y se opera
# en microsegundos enteros; `read -t` recibe siempre el punto, que acepta en
# cualquier locale.
segundos_hasta_alineado() {
    local periodo=$1 us resto
    if [[ -n "${EPOCHREALTIME:-}" ]]; then
        us=${EPOCHREALTIME//[!0-9]/}
        resto=$(( periodo * 1000000 - us % (periodo * 1000000) ))
        printf -v espera_alineada '%d.%06d' $(( resto / 1000000 )) $(( resto % 1000000 ))
    else
        local ahora
        printf -v ahora '%(%s)T' -1
        espera_alineada=$(( periodo - ahora % periodo ))
    fi
}

# esperar_alineado PERIODO → duerme hasta el próximo múltiplo de PERIODO.
esperar_alineado() {
    segundos_hasta_alineado "$1"
    read -r -t "$espera_alineada" -u "$_fd_espera" _ 2>/dev/null
    return 0
}
