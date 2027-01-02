#!/usr/bin/env bash
# scan-file.sh <ruta> — analiza un archivo (o carpeta) con ClamAV a demanda y
# notifica el resultado. Complementa al escáner de descargas: los archivos que
# superan el tope de auto-análisis (o cualquier cosa que quieras comprobar a
# mano) se escanean aquí, sin el tope de auto-análisis (clamscan sí tiene un
# máximo físico de ~2 GiB por fichero). clamscan entra además dentro de archivos
# comprimidos (.rar/.zip/…), así que sirve para revisar un instalador antes de
# extraerlo.
#
# Uso: scan-file.sh /ruta/al/archivo
#   - lo invoca el botón "Escanear" del aviso de archivo grande, y
#   - el campo de ruta de Ajustes › Seguridad.

set -u

APP="Análisis ClamAV"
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

# Actualización de firmas cuando el motor no puede analizar: SIEMPRE con botón, nunca sola. Lo
# automático ocurre una vez, al arrancar Hyprland (`gigishell/autostart.lua` →
# `actualizar-firmas.sh --auto`); a mitad de sesión descargar ~200 MB porque un análisis falló es
# una decisión del usuario, y aquí basta con un clic derecho sobre el popup. `firmas_aviso_con_boton`
# bloquea hasta el clic o su techo de espera, pero este script ya ha terminado su trabajo, así que
# se deja en primer plano (a diferencia de gigishell-eventd, donde detendría el barrido).
UPDATE_SIGS="${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/actualizar-firmas.sh"
# shellcheck source=lib/firmas.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/firmas.sh" 2>/dev/null; then
    firmas_aviso_con_boton() { notificar "$1" -u "$2" "$3" "$4" -t 0; }
fi
notify_sin_firmas() {   # $1 = título, $2 = cuerpo
    if [[ -x "$UPDATE_SIGS" ]]; then
        firmas_aviso_con_boton analisis.sin-firmas normal "$1" "$2"
    else
        notificar analisis.sin-firmas -u normal "$1" "$2 Ejecuta 'sudo freshclam'." -t 10000
    fi
}

f="${1:-}"
f="$(realpath -- "$f" 2>/dev/null || echo "$f")"
name="$(basename -- "$f")"
# Los avisos empiezan por el nombre: con un «-» delante, notify-send lo toma por
# una opción y no sale nada, tampoco el de malware.
[[ "$name" == -* ]] && name="«$name»"
[[ -n "$f" && -e "$f" ]] || { notificar analisis.sin-archivo -u critical "$APP" "No existe: $f" -t 8000; exit 1; }

# La cola de eventd recibe el análisis cuando hay un monitor atendiendo.
# Solo el código 1 es un rechazo suyo, con el motivo en stderr. Con cualquier otro (3: no hay
# monitor; 101, 127, 132…: el binario no funciona) se analiza aquí: un eventd roto no puede
# dejar el archivo sin analizar.
eventd="$HOME/.local/bin/gigishell-eventd"
if [[ -x "$eventd" ]]; then
    motivo=$("$eventd" --pedir analizar "$f" 2>&1 >/dev/null)
    case $? in
        0) exit 0 ;;
        1) notificar analisis.sin-analizar -u critical "$APP" \
               "El monitor no aceptó el análisis de $name${motivo:+: $motivo}" -t 8000
           exit 1 ;;
    esac
fi

# Opciones de clamscan y lectura de su salida. Sin la librería no se analiza: un veredicto a
# medias podría decir «limpio» de algo que ClamAV se saltó.
# shellcheck source=lib/clamav.sh
if ! source "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/hypr}/scripts/lib/clamav.sh" 2>/dev/null; then
    notificar analisis.sin-analizar -u critical "$APP" "Falta lib/clamav.sh: no se ha analizado $name." -t 0
    exit 3
fi

# Motor: preferimos clamscan (standalone, funciona con solo tener las firmas).
# clamdscan necesita el daemon clamd y toma los límites de su propia configuración,
# así que va como último recurso.
clam=()
if command -v clamscan >/dev/null 2>&1; then
    clam=("${CLAMSCAN[@]}" -r)
elif command -v clamdscan >/dev/null 2>&1; then
    clam=(clamdscan --fdpass --no-summary --multiscan)
else
    notificar analisis.sin-clamav -u critical "$APP" \
        "ClamAV no instalado (sudo pacman -S clamav && sudo freshclam)." -t 0
    exit 3
fi

# Prioridad baja: el análisis cede CPU/IO ante el resto del sistema.
lowprio=()
command -v nice   >/dev/null 2>&1 && lowprio+=(nice -n 19)
command -v ionice >/dev/null 2>&1 && lowprio+=(ionice -c 3)

notificar analisis.analizando -u low "Analizando…" "$name — puede tardar en archivos grandes." -t 6000

out=$("${lowprio[@]}" "${clam[@]}" "$f" 2>/dev/null); rc=$?

inciertos=$(clamav_sin_analizar "$out")
case "$(clamav_veredicto "$out" "$rc")" in
    amenaza)
        hits=$(clamav_amenazas "$out" | wc -l)
        first=$(clamav_amenazas "$out" | head -1)
        first=${first##*: }
        notificar analisis.malware -u critical "Malware detectado ($hits)" \
            "$name → ${first% FOUND} — NO lo ejecutes." -t 0 ;;
    incierto)
        if [[ -d "$f" ]]; then
            motivo="$(wc -l <<< "$inciertos") archivo(s) con contraseña o que superan los límites de ClamAV. En el resto no se detectaron amenazas."
        elif [[ "$inciertos" == *": Heuristics.Encrypted."* ]]; then
            motivo="Tiene contraseña y ClamAV no puede abrirlo. Revisa su contenido al extraerlo."
        else
            motivo="Supera los límites de ClamAV y no se ha revisado entero. No lo des por limpio."
        fi
        notificar analisis.sin-analizar -u normal "Sin analizar del todo" "$name: $motivo" -t 0 ;;
    error)
        notify_sin_firmas "$APP" "No se pudo analizar $name (¿sin base de firmas?)." ;;
    *)
        notificar analisis.limpio -u normal "Sin amenazas" "$name: ClamAV no detectó amenazas." -t 8000 ;;
esac
