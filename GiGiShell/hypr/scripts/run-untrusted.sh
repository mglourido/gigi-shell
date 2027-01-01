#!/usr/bin/env bash
# run-untrusted.sh — lanza un archivo potencialmente peligroso de forma segura.
#
#   1) ANÁLISIS: lo escanea con ClamAV (si está instalado). Si da positivo, NO lo
#      lanza y avisa. Si no hay ClamAV, avisa de que va sin analizar.
#   2) CONTENCIÓN: si está limpio, lo ejecuta dentro de una jaula Firejail — con un
#      $HOME desechable donde SOLO se ve este archivo, sin red y sin privilegios, y
#      sin más sockets de la sesión que el de audio y uno de pantalla restringido.
#
# OJO: Firejail NO limpia ni desinfecta el archivo; lo AÍSLA en tiempo de
# ejecución. Es control de daños: si es malware, corre pero no puede tocar tus
# datos reales (documentos, ~/.ssh, tokens, etc.).
#
# Uso: run-untrusted.sh /ruta/al/archivo
#
# Respeta el toggle "Lanzador aislado" (sandboxLaunch en security.json): si el
# usuario lo apagó, no hace nada — igual que el resto de escáneres.

set -u

APP="Lanzador aislado"
NOTIF_APP="Antivirus"
# shellcheck source=lib/notif.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/notif.sh" 2>/dev/null; then
    # Sin la librería se pierde la IDENTIDAD del aviso (deja de poder configurarse por
    # separado en Ajustes > Notificaciones > Sistema), pero NO el aviso: eso sería peor.
    notificar() {
        shift
        local -a _a=(); [[ -n "${NOTIF_APP:-}" ]] && _a=(-a "$NOTIF_APP")
        notify-send -h string:x-gigishell-source:system "${_a[@]}" "$@"
    }
fi

f="${1:-}"

# ── Toggle (ausente/ilegible → activado) ──────────────────────────────────────
SEC_CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/security.json"
if command -v jq >/dev/null 2>&1 && [[ -f "$SEC_CONFIG" ]]; then
    enabled=$(jq -r 'if has("sandboxLaunch") then (.sandboxLaunch|tostring) else "true" end' \
        "$SEC_CONFIG" 2>/dev/null)
    [[ "$enabled" == "false" ]] && exit 0
fi

# ── Validación ────────────────────────────────────────────────────────────────
f="$(realpath -- "$f" 2>/dev/null || echo "$f")"
name="$(basename -- "$f")"
# Los avisos empiezan por el nombre: con un «-» delante, notify-send lo toma por
# una opción y no sale nada, tampoco el de malware.
[[ "$name" == -* ]] && name="«$name»"
[[ -n "$f" && -f "$f" ]] || { notificar aislado.sin-archivo -u critical "$APP" "No existe el archivo: $f" -t 8000; exit 1; }

# ── 1) Análisis previo (ClamAV) ───────────────────────────────────────────────
# clamscan antes que clamdscan: este último toma los límites de la configuración de clamd y daría
# por limpio lo que los supere. Sin la librería no hay veredicto fiable: se avisa como sin antivirus.
clam=()
# shellcheck source=lib/clamav.sh
if source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/clamav.sh" 2>/dev/null; then
    if command -v clamscan >/dev/null 2>&1; then
        clam=("${CLAMSCAN[@]}")
    elif command -v clamdscan >/dev/null 2>&1; then
        clam=(clamdscan --fdpass --no-summary)
    fi
fi

if (( ${#clam[@]} )); then
    out=$("${clam[@]}" "$f" 2>/dev/null); rc=$?
    veredicto=$(clamav_veredicto "$out" "$rc")
    if [[ "$veredicto" == amenaza ]]; then
        notificar aislado.malware -u critical "Malware detectado — NO se lanza" \
            "$name: $(clamav_amenazas "$out" | head -1)" -t 0
        exit 2
    elif [[ "$veredicto" == incierto ]]; then
        notificar aislado.sin-analizar -u normal "Sin analizar del todo" \
            "$name tiene contraseña o supera los límites de ClamAV. Se lanzará contenido, pero no lo des por limpio." -t 10000
    elif [[ "$veredicto" == error ]]; then
        # rc=0 limpio · rc=1 virus (ya cazado arriba) · rc≥2 no se pudo analizar
        # (daemon parado o sin base de firmas). Contenemos igual, pero avisando — con botón para
        # arreglar las firmas de un gesto. **No se actualiza nada solo**: lo automático ocurre una
        # vez al arrancar Hyprland, y ponerse a descargar ~200 MB porque alguien acaba de lanzar un
        # ejecutable sería justo el trabajo de fondo que no se quiere. El aviso va en SUBSHELL de
        # fondo a propósito: el usuario ha pedido **lanzar** algo, y esperar a que mire el popup
        # retrasaría el lanzamiento. El análisis de ESTA ejecución ya no se repite; la
        # actualización sirve para las siguientes.
        UPDATE_SIGS="${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/actualizar-firmas.sh"
        # shellcheck source=lib/firmas.sh
        if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/firmas.sh" 2>/dev/null; then
            firmas_aviso_con_boton() { notificar "$1" -u "$2" "$3" "$4" -t 0; }
        fi
        if [[ -x "$UPDATE_SIGS" ]]; then
            ( firmas_aviso_con_boton aislado.no-analizado normal "No se pudo analizar" \
                "ClamAV no operativo (sin base de firmas o daemon parado). Se lanzará contenido pero SIN analizar." ) &
        else
            notificar aislado.no-analizado -u normal "No se pudo analizar" \
                "ClamAV no operativo (¿falta ejecutar 'sudo freshclam'?). Se lanzará contenido pero SIN analizar." -t 10000
        fi
    fi
else
    notificar aislado.sin-antivirus -u normal "Sin antivirus" \
        "ClamAV no instalado: se lanzará contenido pero SIN analizar. Instala 'clamav' para el escaneo." -t 10000
fi

# ── 2) Contención (Firejail) ──────────────────────────────────────────────────
if ! command -v firejail >/dev/null 2>&1; then
    notificar aislado.falta-firejail -u critical "Falta Firejail" \
        "Instala 'firejail' (sudo pacman -S firejail) para poder lanzar aislado." -t 0
    exit 3
fi

# Cómo ejecutarlo según el tipo.
launch_cmd=()
case "${f,,}" in
    *.exe|*.msi)
        if command -v wine >/dev/null 2>&1; then
            launch_cmd=(wine "$f")
        else
            notificar aislado.falta-wine -u critical "Falta Wine" "Instala 'wine' para ejecutar .exe/.msi." -t 0
            exit 4
        fi ;;
    *.sh)  launch_cmd=(bash "$f") ;;
    *)     chmod +x "$f" 2>/dev/null; launch_cmd=("$f") ;;
esac

notificar aislado.lanzando -u normal "Lanzando aislado" \
    "$name en jaula Firejail (sin red, sin acceso a tus datos)." -t 6000

# --whitelist=$f → el $HOME de la jaula queda vacío salvo este archivo. Pero solo
# vacía el directorio raíz de la ruta que se le da: con el archivo fuera de la
# carpeta personal (USB, /tmp, otro disco, un enlace que sale de ella) el HOME real
# quedaría entero a la vista. Ahí hace falta además --private.
# Con el runtime pasa lo mismo y por eso se listan sus sockets: entero, el programa
# aislado hablaba con el de Hyprland y salía de la jaula (`hyprctl dispatch exec`).
# Y el de Wayland de la sesión tampoco: da teclado virtual y captura, con lo que se sale igual.
# jaula-wayland.py crea uno restringido y sin él no se lanza. X11 va por /tmp/.X11-unix. Los discos montados, tapados salvo
# donde esté el archivo (ahí ya lo recorta --whitelist).
# --noroot sin privilegios · --nodbus aísla del bus · --net=none sin red (evita
# exfiltración/C2). setsid + & para no bloquear al llamante (botón o ajustes).
casa="$(realpath -- "$HOME" 2>/dev/null || echo "$HOME")"
runtime="${XDG_RUNTIME_DIR:-/run/user/$UID}"
wayland="gigishell-jaula-$$.sock"
jaula=()
[[ "$f" == "$casa"/* ]] || jaula+=(--private)
for s in "$wayland" pipewire-0 pulse; do jaula+=(--whitelist="$runtime/$s"); done
jaula+=(--env=WAYLAND_DISPLAY="$wayland")
for d in /mnt /run/media; do [[ "$f" == "$d"/* ]] || jaula+=(--blacklist="$d"); done

(
    setsid -w python3 "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/jaula-wayland.py" "$runtime/$wayland" -- \
        firejail --quiet "${jaula[@]}" --noroot --nodbus --net=none --whitelist="$f" -- "${launch_cmd[@]}" ||
        notificar aislado.sin-wayland -u critical "No se ha lanzado" \
            "No se puede crear el socket Wayland restringido para $name." -t 0
) >/dev/null 2>&1 &

exit 0
