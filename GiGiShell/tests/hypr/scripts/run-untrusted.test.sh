#!/usr/bin/env bash
# Pruebas de run-untrusted.sh: bash tests/hypr/scripts/run-untrusted.test.sh
# Contrato: nunca se ejecuta fuera de la jaula, el malware no se lanza y el HOME real no se ve.
# ClamAV y Firejail son falsos: nada se ejecuta de verdad.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash realpath basename head grep jq chmod
falso notify-send "
for a in \"\$@\"; do
    case \$a in -a|-h|-u|-t|-A|--wait|[!-]*|'') ;; *) exit 1 ;; esac
done
echo \"notify-send \$*\" >> '$REG'"
falso setsid '[[ $1 == -w ]] || exit 9; shift; exec "$@"'
# El helper del socket restringido: `guion socket -- orden…`
falso python3 "echo \"python3 \$*\" >> '$REG'; [[ -f '$T/sin-wayland' ]] && exit 69; shift 3; exec \"\$@\""
falso clamscan "[[ -f '$T/salida' ]] && printf '%s\n' \"\$(< '$T/salida')\"; exit \$(< '$T/codigo')"
falso firejail "echo \"firejail \$*\" >> '$REG'"
# La jaula va en segundo plano: en la copia se espera a que termine.
copiar run-untrusted.sh ') >/dev/null 2>&1 &' ') >/dev/null 2>&1' \
    'in /mnt /run/media' "in $T/mnt /run/media"
mkdir -p "$CASA/Descargas" "$T/usb" "$T/mnt"
for f in "$CASA/Descargas/juego.sh" "$T/usb/juego.sh" "$T/usb/-raro.sh" "$T/usb/juego.exe" "$T/mnt/juego.sh"; do : > "$f"; done

lanzar() {   # $1 = archivo, $2 = salida de clamscan, $3 = código
    printf '%s' "${2:-}" > "$T/salida"; echo "${3:-0}" > "$T/codigo"
    limpiar_registro
    aislado "$COPIA" "$1"
}
jaula() { grep '^firejail' "$REG"; }

# Del runtime solo se ven pantalla y audio: con el directorio entero, el programa aislado hablaba
# con el socket de Hyprland y salía de la jaula (`hyprctl dispatch exec`).
lanzar "$CASA/Descargas/juego.sh"
contiene "sin red, sin root y con solo ese archivo; del runtime, el socket restringido y el audio" \
    "^firejail --quiet --whitelist=$RUN/gigishell-jaula-[0-9]+.sock --whitelist=$RUN/pipewire-0 --whitelist=$RUN/pulse --env=WAYLAND_DISPLAY=gigishell-jaula-[0-9]+.sock --blacklist=$T/mnt --blacklist=/run/media --noroot --nodbus --net=none --whitelist=$CASA/Descargas/juego.sh -- bash " "$(jaula)"
contiene "la jaula corre por el helper, que crea ese socket" \
    "^python3 $CASA/.config/hypr/scripts/jaula-wayland.py $RUN/gigishell-jaula-[0-9]+.sock -- firejail " "$(registro)"
no_contiene "el socket de Wayland de la sesión no entra" "whitelist=$RUN/wayland-0" "$(jaula)"

# Sin socket restringido no se lanza: con el normal, el programa tendría teclado virtual y captura.
: > "$T/sin-wayland"
lanzar "$CASA/Descargas/juego.sh"
igual "sin socket restringido no se lanza nada" "" "$(jaula)"
igual "y se dice" "aislado.lanzando aislado.sin-wayland" "$(eventos)"
rm "$T/sin-wayland"

# --whitelist solo vacía el directorio raíz de la ruta: fuera del HOME, el HOME quedaría entero.
lanzar "$T/usb/juego.sh"
contiene "fuera de la carpeta personal, HOME desechable" '^firejail .*--private .*--net=none' "$(jaula)"
ln -s "$T/usb/juego.sh" "$CASA/Descargas/enlace.sh"
lanzar "$CASA/Descargas/enlace.sh"
contiene "un enlace que sale de la carpeta, también" '--private ' "$(jaula)"

limpiar_registro; printf '' > "$T/salida"; echo 0 > "$T/codigo"
aislado XDG_RUNTIME_DIR= "$COPIA" "$CASA/Descargas/juego.sh"
contiene "sin XDG_RUNTIME_DIR, el de siempre (nunca la raíz)" '--whitelist=/run/user/[0-9]+/gigishell-jaula-[0-9]+.sock --whitelist=/run/user/[0-9]+/pipewire-0 ' "$(jaula)"

# Un archivo de un disco montado se ve; los demás montajes siguen tapados.
lanzar "$T/mnt/juego.sh"
no_contiene "no tapa el disco donde está el archivo" "--blacklist=$T/mnt" "$(jaula)"
contiene "el otro sigue tapado" '--blacklist=/run/media ' "$(jaula)"

lanzar "$T/usb/juego.sh" '/x: Eicar-Test-Signature FOUND' 1; igual "malware: código" 2 $?
igual "malware: no se lanza" "" "$(jaula)"
lanzar "$T/usb/-raro.sh" '/x: Eicar-Test-Signature FOUND' 1
igual "malware con nombre que empieza por guion: se avisa" aislado.malware "$(eventos)"

lanzar "$T/usb/juego.sh" '/x: Heuristics.Encrypted.Zip FOUND' 1
igual "sin analizar del todo: avisa" "aislado.sin-analizar aislado.lanzando" "$(eventos)"
lanzar "$T/usb/juego.sh" '' 2
contiene "sin firmas: avisa" 'aislado.no-analizado' "$(eventos)"
contiene "pero contenido" '^firejail' "$(registro)"

lanzar "$T/usb/juego.exe"; igual "sin wine: código" 4 $?
igual "sin wine: no se ejecuta" "" "$(jaula)"
lanzar "$T/usb/no-existe"; igual "no existe" aislado.sin-archivo "$(eventos)"

echo '{"sandboxLaunch":false}' > "$CASA/.config/gigishell/security.json"
lanzar "$T/usb/juego.sh"; igual "apagado: no hace nada" "" "$(registro)"
rm "$CASA/.config/gigishell/security.json"

rm "$BIN/firejail"
lanzar "$T/usb/juego.sh"; igual "sin firejail: código" 3 $?
contiene "sin firejail: lo dice y no lanza" 'aislado.falta-firejail' "$(eventos)"
no_contiene "nada se lanza" 'aislado.lanzando' "$(eventos)"
fin
