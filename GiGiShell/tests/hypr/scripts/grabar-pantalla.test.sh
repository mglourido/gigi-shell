#!/usr/bin/env bash
# grabar-pantalla.sh: el mismo atajo empieza y detiene (SIGINT, para cerrar bien el MP4), el
# codificador degrada sin perder la grabación y un estado viejo nunca mata un proceso ajeno.
# El wf-recorder es un falso, pero un PROCESO de verdad: el script lo reconoce por /proc.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades jq awk grep flock tail mkdir rm date sleep cat dirname
PYTHON=$(command -v python3) || { echo "FALLO: hace falta python3"; exit 1; }
anotar notify-send
REC=$T/grabador GRAB=$T/videos ESTADO=$RUN/gigishell/grabacion-pantalla.estado
mkdir -p "$REC" "$T/ps" "$T/drm"
limpiar_procesos() {   # solo los falsos que ha arrancado este test
    local p
    while read -r p; do kill -9 "$p" 2>/dev/null; done < <(cat "$REC/pids" 2>/dev/null)
    [[ -n "${AJENO:-}" ]] && kill "$AJENO" 2>/dev/null
}
trap 'limpiar_procesos; rm -rf "${T:?}"' EXIT

# Python y no bash: bash lanza los `&` con SIGINT ignorado y un script de shell ya no puede atraparlo.
rm -f "$BIN/wf-recorder"
cat > "$BIN/wf-recorder" <<FIN
#!$PYTHON -I
import os, signal, sys, time
rec, args = "$REC", sys.argv[1:]
codec = args[args.index("-c") + 1] if "-c" in args else "software"
ruta = args[args.index("-f") + 1]
open(rec + "/llamadas", "a").write(" ".join(args) + "\n")
if codec in open(rec + "/fallan").read().split():
    sys.exit("no se pudo abrir " + codec)
def parar(*_):
    open(ruta, "w").write("mp4 cerrado")
    open(rec + "/int", "a").write("INT\n")
    sys.exit(0)
signal.signal(signal.SIGINT, parar)
open(rec + "/pids", "a").write("%d\n" % os.getpid())
for _ in range(300):
    time.sleep(0.05)
FIN
chmod +x "$BIN/wf-recorder"
falso hyprctl "case \$1 in monitors) cat '$T/monitors';; clients) cat '$T/clients';; esac"
falso pactl "case \$1 in get-default-sink) echo salida_falsa;; list) cat '$T/fuentes';; esac"
falso xdg-user-dir "echo '$T/xdg'"
falso slurp "while read -r l; do echo \"\$l\" >> '$REC/slurp'; done; [[ -e '$T/escape' ]] && exit 1; echo '10,20 300x400'"
echo '[{"name":"DP-9","focused":false,"activeWorkspace":{"id":2}},{"name":"DP-1","focused":true,"activeWorkspace":{"id":1}}]' > "$T/monitors"
printf '1\tsalida_falsa.monitor\tPipeWire\n' > "$T/fuentes"

copiar grabar-pantalla.sh
mkdir -p "$T/guion/lib"
ln -s "$GUIONES/lib/avisos-pantalla.sh" "$GUIONES/lib/grabar-pantalla-fuentes.sh" "$T/guion/lib/"
sed -e "s@SUMINISTROS=/sys/class/power_supply@SUMINISTROS=$T/ps@" \
    -e "s@/sys/class/drm/renderD@$T/drm/renderD@" \
    "$GUIONES/lib/grabar-pantalla-codecs.sh" > "$T/guion/lib/grabar-pantalla-codecs.sh"

gpu() {   # nodo fabricante boot_vga
    mkdir -p "$T/drm/$1/device"; echo "$2" > "$T/drm/$1/device/vendor"; echo "$3" > "$T/drm/$1/device/boot_vga"
}
fuente() {   # nombre tipo [scope] [online]
    mkdir -p "$T/ps/$1"; echo "$2" > "$T/ps/$1/type"
    [[ -n "${3:-}" ]] && echo "$3" > "$T/ps/$1/scope"
    [[ -n "${4:-}" ]] && echo "$4" > "$T/ps/$1/online"
    return 0
}
reiniciar() {   # codecs que fallan
    limpiar_procesos; limpiar_registro
    rm -rf "${REC:?}"/* "${GRAB:?}" "${ESTADO:?}" "${T:?}/escape"
    echo "${1:-}" > "$REC/fallan"; : > "$REC/llamadas"
}
pulsar() { aislado GIGISHELL_GRABACION_DIRECTORIO="$GRAB" "$BASH_REAL" "$COPIA" "$@" > "$T/sal" 2>&1; }
# Primera pulsación: queda esperando al grabador. Vuelve cuando este ya atiende señales.
empezar() {
    pulsar "$@" & PRIMERA=$!
    local i; for i in {1..100}; do [[ -s $REC/pids ]] && break; sleep 0.05; done
    [[ -s $REC/pids ]] || fallo "no arrancó el grabador" "$(cat "$T/sal")"
    sleep 0.7   # la ventana de 0,5 s en la que el script decide si el codec vale
}
codecs() { while read -r l; do [[ "$l" =~ -c\ ([^ ]+) ]] && printf '%s ' "${BASH_REMATCH[1]}" || printf 'software '; done < "$REC/llamadas"; }

gpu renderD128 0x1002 1

# Empezar y detener
reiniciar; empezar
contiene "monitor con el foco y audio interno" '^-o DP-1 -c h264_nvenc --audio=salida_falsa.monitor -f .*/grabacion_[0-9_]+\.mp4$' "$(cat "$REC/llamadas")"
ruta=$(sed -n 2p "$ESTADO")
pulsar; rc=$?
igual "la segunda pulsación sale bien" 0 "$rc"
wait "$PRIMERA"; igual "y la primera termina bien" 0 "$?"
igual "se detiene con SIGINT, una vez" "INT" "$(cat "$REC/int")"
contiene "avisa con la acción de abrir" "grabacion.guardada.*x-gigishell-archivo:$ruta" "$(registro)"
veces "sin otra grabación" 1 . "$(cat "$REC/llamadas")"
[[ -e $ESTADO ]] && fallo "el estado sigue tras acabar"

# Respaldo de codificador
reiniciar "h264_nvenc"; empezar
igual "sin NVENC va por VA-API" "h264_nvenc h264_vaapi " "$(codecs)"
contiene "en el nodo de la GPU" '-c h264_vaapi -d /dev/dri/renderD128' "$(cat "$REC/llamadas")"
no_contiene "cambiar de codec no es un error" 'grabacion.error' "$(registro)"
pulsar; wait "$PRIMERA"
reiniciar "h264_nvenc h264_vaapi"; empezar
igual "sin hardware, por software" "h264_nvenc h264_vaapi software " "$(codecs)"
pulsar; wait "$PRIMERA"
reiniciar "h264_nvenc h264_vaapi software"
pulsar; igual "ninguno arranca" 1 "$?"
contiene "se avisa con el motivo" 'grabacion.error.*no se pudo abrir software' "$(registro)"
[[ -e $ESTADO ]] && fallo "estado de una grabación que no empezó"

# Corriente: qué codificador va primero
primero() { reiniciar; empezar; codecs | cut_primero; pulsar; wait "$PRIMERA"; }
cut_primero() { read -r a _; echo "$a"; }
rm -rf "${T:?}/ps"/*; fuente hidpp_battery_0 Battery Device
igual "un sobremesa con ratón inalámbrico está enchufado" h264_nvenc "$(primero)"
rm -rf "${T:?}/ps"/*; fuente BAT0 Battery; fuente AC Mains "" 0
igual "portátil desenchufado: la GPU que pinta" h264_vaapi "$(primero)"
echo 1 > "$T/ps/AC/online"
igual "portátil enchufado" h264_nvenc "$(primero)"
rm -rf "${T:?}/ps"/*

# Un estado viejo no toca a un proceso ajeno (PID reciclado)
reiniciar
sleep 30 & AJENO=$!
mkdir -p "${ESTADO%/*}"; printf '%s\n%s\n' "$AJENO" "$GRAB/viejo.mp4" > "$ESTADO"
empezar
kill -0 "$AJENO" 2>/dev/null || fallo "mató un proceso que no era el grabador"
[[ "$(head -n1 "$ESTADO")" != "$AJENO" ]] || fallo "el estado sigue apuntando al proceso ajeno"
pulsar; wait "$PRIMERA"; kill "$AJENO" 2>/dev/null; AJENO=""
reiniciar; printf 'basura\n' > "$ESTADO"; empezar
contiene "estado corrupto: empieza igual" '^-o DP-1' "$(cat "$REC/llamadas")"
pulsar; wait "$PRIMERA"

# Ventana: solo lo seleccionable, y Escape no es un error
cat > "$T/clients" <<'FIN'
[{"workspace":{"id":1},"mapped":true,"hidden":false,"at":[10,20],"size":[300,400]},
 {"workspace":{"id":7},"mapped":true,"hidden":false,"at":[1,1],"size":[50,50]},
 {"workspace":{"id":1},"mapped":true,"hidden":true,"at":[2,2],"size":[50,50]},
 {"workspace":{"id":2},"mapped":true,"hidden":false,"at":[3,3],"size":[0,0]}]
FIN
reiniciar; empezar ventana
igual "solo la ventana visible" "10,20 300x400" "$(cat "$REC/slurp")"
contiene "graba su geometría" '^-g 10,20 300x400 .*/grabacion_ventana_' "$(cat "$REC/llamadas")"
pulsar ventana; wait "$PRIMERA"
reiniciar; : > "$T/escape"; pulsar ventana; igual "Escape sale con 0" 0 "$?"
igual "sin grabar ni avisar" "" "$(cat "$REC/llamadas")$(registro)"

# Región: el mismo directorio, con parada manual y sin tomar el estado del toggle.
reiniciar; empezar region
contiene "región sin audio ni códec forzado" "^-g 10,20 300x400 -f $GRAB/[0-9_]+\\.mp4$" "$(cat "$REC/llamadas")"
[[ ! -e "$ESTADO" ]] || fallo "la región usa el estado del toggle"
kill -INT "$(cat "$REC/pids")"
wait "$PRIMERA"
reiniciar; : > "$T/escape"; pulsar region; igual "región cancelada" 0 "$?"
igual "cancelar región no inicia el grabador" "" "$(cat "$REC/llamadas")"

# Sin la fuente del audio interno no se graba a ciegas
reiniciar; printf '1\totra_cosa\tPipeWire\n' > "$T/fuentes"
pulsar; igual "sin fuente .monitor" 1 "$?"
contiene "aviso" 'grabacion.error.*salida_falsa.monitor' "$(registro)"
igual "sin grabador" "" "$(cat "$REC/llamadas")"
fin
