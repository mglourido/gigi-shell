#!/usr/bin/env bash
# borrar-cache-antivirus.sh — deja el escáner de Descargas de gigishell-eventd como recién instalado.
#
# Lo dispara el botón «Borrar caché del escáner» de Ajustes › Seguridad › Antivirus
# (servicios/seguridad/cacheAntivirus.ts), que es quien notifica el resultado: este script solo
# sale con 0 o con != 0 y el motivo por stderr.
#
# QUÉ SE BORRA (todo en ~/.cache/gigishell, todo regenerable):
#   download-index           firma (mtime, tamaño) de cada fichero ya visto en Descargas
#   download-hashes          XXH64 de lo que ClamAV ya dio por limpio
#   download-reintentos.json contador de reintentos de lo que no se pudo analizar
#   firmas-auto              antirrebote de `actualizar-firmas.sh --auto`
# y la lista temporal del lote (`$XDG_RUNTIME_DIR/gigishell-eventd-lote.*`), que se queda huérfana
# si el daemon muere a mitad de un `clamscan`. NO se toca `clamav-*.sha256`: es la caché de
# `bin/verify-files.sh` (herramienta de desarrollo), no del antivirus del escritorio.
# Consecuencia: el siguiente barrido vuelve a analizar TODA la carpeta Descargas.
#
# POR QUÉ HAY QUE PARAR EL DAEMON: eventd tiene las cachés EN MEMORIA y las reescribe tras cada
# barrido, así que borrar los ficheros con él vivo no serviría (o duraría hasta el próximo
# barrido). Y el orden importa: primero muere, LUEGO se borra. Al revés, un barrido que terminase
# entre el borrado y la muerte volvería a escribir el índice viejo y la instancia nueva lo cargaría.
# Se le manda SIGTERM al supervisor (el pid de su cerrojo, el mismo mecanismo con el que una
# instancia nueva retira a la anterior); el trabajador muere con él por PR_SET_PDEATHSIG, pero esa
# señal es asíncrona, así que se esperan los dos. Por pid y no con `pkill -x`, para no llevarse un
# `gigishell-eventd --simular` que alguien tenga abierto en una terminal.
#
# Solo se relanza si estaba corriendo: si el supervisor se detuvo (5 caídas en 10 minutos) o el
# usuario lo paró, resucitarlo desde un botón de caché no es lo que se ha pedido.

set -u

BIN="$HOME/.local/bin/gigishell-eventd"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/gigishell"
RUNTIME="${XDG_RUNTIME_DIR:-}"
[[ -n "$RUNTIME" && -d "$RUNTIME" ]] || RUNTIME="$CACHE"
PIDFILE="$RUNTIME/gigishell-eventd.pid"
ESPERA_MAX_DS=50   # décimas de segundo

vivo() { kill -0 "$1" 2>/dev/null; }

estaba_corriendo=false
supervisor=""
[[ -r "$PIDFILE" ]] && supervisor=$(tr -dc '0-9' < "$PIDFILE")
# El pid del cerrojo solo vale si ese proceso ES eventd: el fichero sobrevive a su dueño y el pid
# puede haberse reutilizado.
if [[ -n "$supervisor" ]] && (( supervisor > 1 )) \
    && [[ "$(cat "/proc/$supervisor/comm" 2>/dev/null)" == gigishell-event ]]; then
    estaba_corriendo=true
    mapfile -t trabajadores < <(pgrep -x -P "$supervisor" gigishell-event 2>/dev/null)
    # El `clamscan` de un barrido en curso no muere con el trabajador (no lleva PDEATHSIG) y
    # seguiría analizando un lote que ya no le importa a nadie.
    hijos=()
    for t in "${trabajadores[@]}"; do mapfile -t -O "${#hijos[@]}" hijos < <(pgrep -P "$t" 2>/dev/null); done
    kill -TERM "$supervisor" 2>/dev/null
    (( ${#hijos[@]} )) && kill -TERM "${hijos[@]}" 2>/dev/null
    for ((i = 0; i < ESPERA_MAX_DS; i++)); do
        quedan=false
        for p in "$supervisor" "${trabajadores[@]}" "${hijos[@]}"; do vivo "$p" && quedan=true; done
        $quedan || break
        sleep 0.1
    done
    if $quedan; then
        echo "gigishell-eventd no se detuvo a tiempo; no se ha borrado nada" >&2
        exit 1
    fi
fi

rc=0
for f in download-index download-hashes download-reintentos.json firmas-auto; do
    rm -f -- "$CACHE/$f" || { echo "no pude borrar $CACHE/$f" >&2; rc=1; }
done
rm -f -- "$RUNTIME"/gigishell-eventd-lote.* 2>/dev/null

if $estaba_corriendo; then
    if [[ -x "$BIN" ]]; then
        # setsid -f: el daemon no puede quedar colgando de este script ni de AGS.
        setsid -f "$BIN" </dev/null >/dev/null 2>&1 \
            || { echo "no pude volver a lanzar gigishell-eventd" >&2; rc=1; }
    else
        echo "no encuentro $BIN para volver a lanzarlo" >&2
        rc=1
    fi
fi
exit "$rc"
