#!/usr/bin/env bash
# wallpaper.sh: que el fondo pedido se aplique y se guarde, que un fallo de cada pieza se degrade sin
# dejar el escritorio en negro, y el relevo con un fondo de vídeo (mpvpaper y su IPC falsos).
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades jq readlink dirname mkdir mktemp mv rm grep shuf cat setsid ln ps
PYTHON=$(command -v python3) || { echo "FALLO: hace falta python3"; exit 1; }
limpiar_procesos() {   # solo los falsos que ha arrancado este test
    local p; while read -r p; do kill "$p" 2>/dev/null; done < <(cat "$T/mpv.pids" 2>/dev/null)
    [[ -n "${IPC:-}" ]] && kill "$IPC" 2>/dev/null
}
trap 'limpiar_procesos; rm -rf "${T:?}"' EXIT

R=$T/repo F=$T/repo/Wallpapers
mkdir -p "$R/hypr/scripts/lib" "$F" "$T/videos" "$CASA/.local/bin" "$RUN/gigishell"
ln -s "$GUIONES/lib/formatos-fondo.json" "$GUIONES/lib/gaming-gate.sh" "$R/hypr/scripts/lib/"
# Sin el /proc real: la edad de Hyprland sale de ficheros fijos.
copiar wallpaper.sh /proc/uptime "$T/uptime" '/proc/$pid/stat' "$T/stat"
mv "$COPIA" "$R/hypr/scripts/wallpaper.sh"
COPIA=$R/hypr/scripts/wallpaper.sh
ESTADO=$CASA/.config/gigishell/wallpaper.json
PREFS=$CASA/.config/gigishell/preferences.json
BINARIO=$CASA/.local/bin/gigishell-transicion-fondo
echo '100.00 1.0' > "$T/uptime"   # Hyprland arrancó en el tic 9900: tiene 1 s
echo '1 (Hyprland) S 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 9900 0' > "$T/stat"

# El selector y la preparación son falsos; `-I -` (el IPC con mpv) va al Python de verdad.
falso python3 "case \"\$1\" in
  -I) exec '$PYTHON' \"\$@\";;
  *wallpaper-select.py) echo \"selector \$2\" >> '$REG'; [[ -e '$T/eleccion' ]] || exit 1; cat '$T/eleccion';;
  *preparar-fondo.py)
    [[ -e '$T/noprep' ]] && exit 1
    case \"\$2\" in
      *.mp4) echo '{\"tipo\":\"video\",\"primer\":\"$T/primer.png\",\"mostrar\":\"x\",\"perfil\":true,\"mpv\":{\"speed\":\"1\",\"aid\":\"no\",\"vf\":\"\"}}';;
      *) echo \"{\\\"tipo\\\":\\\"imagen\\\",\\\"mostrar\\\":\\\"\$2\\\",\\\"perfil\\\":true}\";;
    esac;;
esac"
falso awww "echo \"awww \$*\" >> '$REG'; [[ \$1 == query ]] && cat '$T/query'; :"
falso sleep "echo \"sleep \$1\" >> '$REG'
[[ -e '$T/medir' && \$(grep -c '^sleep 0.1' '$REG') -ge 3 ]] && { echo '{\"esperaArranqueFondo\": 5}' > '$PREFS'; rm '$T/medir'; }; :"
falso mpvpaper "echo \"mpvpaper \$*\" >> '$REG'; echo \$\$ >> '$T/mpv.pids'; exec {f}<> <(:); read -r -t 30 -u \$f"
falso xdg-user-dir "echo '$T/videos'"
anotar pkill
: > "$T/primer.png"; : > "$R/hypr/fondo-predeterminado.jpg"; : > "$F/uno.jpg"; : > "$F/dos fondos.png"; : > "$F/clip.mp4"
UNO=$F/uno.jpg DOS="$F/dos fondos.png" CLIP=$F/clip.mp4

reiniciar() {
    limpiar_procesos; limpiar_registro
    rm -f "${T:?}/eleccion" "${T:?}/noprep" "${T:?}/medir" "${PREFS:?}" "${BINARIO:?}" "${RUN:?}"/gigishell/*
    echo '{"randomOnStart":false,"current":"/antes.jpg","currentGroup":"g0","otra":1}' > "$ESTADO"
    echo ': DP-1: 2560x1440, scale: 1' > "$T/query"
}
correr() { aislado "$BASH_REAL" "$COPIA" "$@" > "$T/sal" 2>&1; }
estado() { jq -c '[.randomOnStart,.current,.currentGroup,.otra]' "$ESTADO"; }
binario() {   # rc
    printf '#!%s\necho "binario $*" >> %q\nexit %s\n' "$BASH_REAL" "$REG" "$1" > "$BINARIO"; chmod +x "$BINARIO"
}
espera_mpv() { local i; for i in {1..50}; do grep -q '^mpvpaper' "$REG" && return; "$(type -P sleep)" 0.05; done; }

# ── Aplicar y guardar ─────────────────────────────────────────────────────────
reiniciar; correr "$DOS"; igual "ruta elegida: rc" 0 "$?"
igual "guarda el fondo, sin grupo y sin pisar lo ajeno" "[false,\"$DOS\",\"\",1]" "$(estado)"
contiene "sin binario: fundido de awww" "^awww img $DOS --transition-type fade" "$(registro)"

reiniciar; : > "$ESTADO"; correr "$UNO"
igual "un estado de 0 bytes se reescribe entero" "[true,\"$UNO\",\"\",null]" "$(estado)"
reiniciar; echo '{"current":' > "$ESTADO"; correr "$UNO"
igual "un estado cortado también" "[true,\"$UNO\",\"\",null]" "$(estado)"

reiniciar; correr /no/existe.jpg; igual "ruta que no existe" 1 "$?"
igual "no toca nada" '[false,"/antes.jpg","g0",1]|' "$(estado)|$(registro)"

# ── Selector ──────────────────────────────────────────────────────────────────
reiniciar; printf '\t%s\n' "$DOS" > "$T/eleccion"; correr --auto
igual "fondo suelto (grupo vacío) elegido por el selector" "[false,\"$DOS\",\"\",1]" "$(estado)"
reiniciar; printf 'g1\t%s\n' "$UNO" > "$T/eleccion"; correr --grupo g1
igual "variante de un grupo" "[false,\"$UNO\",\"g1\",1]" "$(estado)"
reiniciar; : > "$T/eleccion"; correr --auto
igual "--auto sin decisión no repinta" "selector auto" "$(registro)"
reiniciar; correr --auto
igual "--auto con el selector roto tampoco" "selector auto" "$(registro)"
reiniciar; correr --grupo ""; igual "--grupo sin id" "" "$(registro)"

# Con el selector roto, el sorteo plano: mayúsculas y subcarpetas sí; Wallpaper Engine y enlaces no.
reiniciar
P=$T/plano; mkdir -p "$P/fuera"; mv "$F"/* "$P/"; : > "$P/fuera/enlazado.jpg"
mkdir -p "$F/motor" "$F/sub"; : > "$F/motor/project.json"; : > "$F/motor/preview.gif"; : > "$F/notas.txt"
ln -s "$P/fuera" "$F/enlace"; : > "$F/sub/Foto Nueva.JPG"
for _ in 1 2 3 4 5 6; do
    correr --random
    igual "sorteo plano" "$F/sub/Foto Nueva.JPG" "$(jq -r .current "$ESTADO")"
done
rm -rf "${F:?}"/*; mv "$P/uno.jpg" "$P/dos fondos.png" "$P/clip.mp4" "$F/"

# ── Transición del binario ────────────────────────────────────────────────────
reiniciar; binario 0; correr "$UNO"
contiene "el binario recibe imagen y clave" "^binario --nuevo $UNO --clave-de $UNO" "$(registro)"
no_contiene "si va bien, awww no repinta" '^awww img' "$(registro)"
reiniciar; binario 1; correr "$UNO"; contiene "si falla, awww" "^awww img $UNO" "$(registro)"
reiniciar; binario 143; correr "$CLIP"
no_contiene "reemplazado por otra llamada: ni awww ni su vídeo" '^(awww img|mpvpaper)' "$(registro)"
reiniciar; binario 0; echo '{"transicionFondo": "awww"}' > "$PREFS"; correr "$UNO"
no_contiene "desactivada en Ajustes" '^binario' "$(registro)"
for caso in 'true no' 'false si'; do
    read -r ahorro llamado <<< "$caso"
    reiniciar; binario 0; echo '{"transicionFondo":"ahorro"}' > "$PREFS"
    echo "{\"powerSave\":$ahorro,\"pid\":$$}" > "$CASA/.config/gigishell/runtime-state.json"
    correr "$UNO"
    igual "«solo sin ahorro» con powerSave=$ahorro" "$llamado" "$(grep -q '^binario' "$REG" && echo si || echo no)"
done
rm -f "$CASA/.config/gigishell/runtime-state.json"

# ── Vídeo ─────────────────────────────────────────────────────────────────────
reiniciar; correr "$CLIP"; espera_mpv
contiene "debajo, el primer fotograma" "^awww img $T/primer.png" "$(registro)"
contiene "mpvpaper con las propiedades de la ficha, sin las vacías" \
    "^mpvpaper -p -a FULL -o loop panscan=1.0 input-ipc-server=$RUN/gigishell/mpvpaper.sock speed=1 aid=no ALL $CLIP\$" "$(registro)"
read -r MPV < "$RUN/gigishell/mpvpaper.pid"
kill -0 "$MPV" 2>/dev/null || fallo "el PID guardado no es el de mpvpaper"

reiniciar; : > "$T/noprep"; correr "$CLIP"; igual "vídeo ilegible: no se aplica" "1" "$?"
igual "y el estado queda como estaba" '[false,"/antes.jpg","g0",1]' "$(estado)"
reiniciar; : > "$T/noprep"; correr "$UNO"; contiene "imagen que no se pudo ajustar: tal cual" "^awww img $UNO" "$(registro)"

# Al salir de un vídeo se congela el fotograma que se ve. mpv manda eventos a todos sus clientes:
# aquí uno llega antes que la respuesta.
reiniciar; correr "$CLIP"; espera_mpv
read -r MPV < "$RUN/gigishell/mpvpaper.pid"
"$PYTHON" -I - "$RUN/gigishell/mpvpaper.sock" <<'PY' &
import json, socket, sys, time
s = socket.socket(socket.AF_UNIX); s.bind(sys.argv[1]); s.listen(); s.settimeout(15)
c = s.accept()[0]
orden = json.loads(c.makefile("rb").readline())["command"]
c.sendall(b'{"event":"playback-restart"}\n'); time.sleep(0.2)
open(orden[1], "w").write("fotograma")
c.sendall(b'{"data":null,"request_id":0,"error":"success"}\n'); time.sleep(0.2)
PY
IPC=$!
for _ in {1..50}; do [[ -S $RUN/gigishell/mpvpaper.sock ]] && break; "$(type -P sleep)" 0.05; done
limpiar_registro; correr "$UNO"; wait "$IPC" 2>/dev/null; IPC=""
igual "primero el fotograma congelado sin transición, luego el fondo nuevo" \
    "awww img $RUN/gigishell/fondo-congelado.png --transition-type none|awww img $UNO" \
    "$(grep -o "^awww img $RUN/gigishell/fondo-congelado.png --transition-type none\|^awww img $UNO" "$REG" | { mapfile -t l; IFS='|'; echo "${l[*]}"; })"
estado_mpv() { ps -o stat= -p "$MPV" 2>/dev/null; }
for _ in {1..20}; do
    estado=$(estado_mpv)
    [[ -z "$estado" || "$estado" == Z* ]] && break
    "$(type -P sleep)" 0.05
done
estado=$(estado_mpv)
[[ -n "$estado" && "$estado" != Z* ]] && fallo "mpvpaper sigue vivo tapando el fondo nuevo"
[[ -e $RUN/gigishell/fondo-congelado.png || -e $RUN/gigishell/mpvpaper.pid ]] && fallo "quedan restos en RUN"

# Un PID que ya no es de mpvpaper no se toca.
reiniciar; echo $$ > "$RUN/gigishell/mpvpaper.pid"; correr "$UNO"; igual "PID reciclado" 0 "$?"

# Tras editar la ficha del fondo puesto: se repinta ese, sin guardar ni sortear.
reiniciar; echo "{\"current\":\"$UNO\"}" > "$ESTADO"; correr --refrescar
igual "imagen: fundido corto y nada más" "awww img $UNO --transition-type fade --transition-duration 0.4" "$(registro)"
reiniciar; echo "{\"current\":\"$CLIP\"}" > "$ESTADO"; correr --refrescar; espera_mpv
contiene "vídeo con mpvpaper caído: se relanza" "^mpvpaper .* ALL $CLIP\$" "$(registro)"
reiniciar; correr --refrescar; igual "el fondo puesto ya no existe: nada" "0:" "$?:$(registro)"

# ── Arranque ──────────────────────────────────────────────────────────────────
arrancar() {   # preferencias salida-de-awww
    reiniciar; printf 'g1\t%s\n' "$UNO" > "$T/eleccion"
    [[ -n "$1" ]] && echo "$1" > "$PREFS"; [[ -n "${2:-}" ]] && printf '%s\n' "$2" > "$T/query"
    correr
}
espera() { local s=""; while read -r a b; do [[ $a == sleep ]] && s+="$b "; done < "$REG"; echo "${s% }"; }
arrancar ""; igual "monitor externo: 2,8 s desde que arrancó Hyprland" "1.800" "$(espera)"
igual "y aplica lo del selector" "[false,\"$UNO\",\"g1\",1]" "$(estado)"
contiene "antes, el fondo predeterminado sin transición" '^awww img .*fondo-predeterminado.jpg --transition-type none' "$(registro)"
contiene "si no hay transición del binario, se abre en círculo" "^awww img $UNO --transition-type grow" "$(registro)"
arrancar "" ': eDP-1: 1920x1080, scale: 1'; igual "solo panel interno: sin espera" "" "$(espera)"
arrancar "" $': eDP-1: 1920x1080\n: HDMI-A-1: 1920x1080'; igual "portátil con externo" "1.800" "$(espera)"
arrancar '{"esperaArranqueFondo": 5}'; igual "espera fijada en Ajustes" "4.000" "$(espera)"
arrancar '{"esperaArranqueFondo": 2.05}'; igual "con decimales" "1.050" "$(espera)"
arrancar '{"esperaArranqueFondo": 0.5}'; igual "menor que lo ya transcurrido" "" "$(espera)"
reiniciar; printf 'g1\t%s\n' "$UNO" > "$T/eleccion"; : > "$T/medir"; echo '{"medirEsperaArranque": true}' > "$PREFS"; correr
igual "con medición pendiente espera a que acabe y usa el valor nuevo" "0.1 0.1 0.1 4.000" "$(espera)"
arrancar ""; rm "$R/hypr/fondo-predeterminado.jpg"; binario 0; limpiar_registro; correr
contiene "sin fondo predeterminado, la animación sale de negro" '^binario .*--desde-negro' "$(registro)"
fin
