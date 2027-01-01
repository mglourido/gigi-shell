#!/usr/bin/env bash
# captura-pantalla.sh: aviso solo si el fichero existe (hyprshot miente con su código), y los popups
# ocultos para la captura completa vuelven siempre.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades mkdir date sleep rm cat flock dirname
anotar notify-send
mkdir -p "$CASA/.config/hypr/scripts"
falso hyprshot "printf 'hyprshot %s\n' \"\$*\" >> '$REG'
[[ -e '$T/cancelada' ]] && exit 1
[[ -e '$T/muerte' ]] && kill -TERM \$PPID
while [[ \$# -gt 0 ]]; do case \$1 in -o) o=\$2; shift;; -f) f=\$2; shift;; esac; shift; done
# Como el hyprshot real: termina antes de que grim escriba la imagen.
[[ -e '$T/tardia' ]] && { { sleep 0.4; echo png > \"\${o%/}/\$f\"; } & exit 1; }
[[ -e '$T/lenta' ]] && sleep 1
echo png > \"\${o%/}/\$f\"; exit 1"
# AGS falso: apunta la petición y contesta con el código pedido.
pedir() {
    cat > "$CASA/.config/hypr/scripts/pedir-ags.sh" <<FIN
#!$BASH_REAL
echo "pedir \$*" >> '$REG'
exit $1
FIN
    chmod +x "$CASA/.config/hypr/scripts/pedir-ags.sh"
}
D="$T/Mis capturas"
capturar() { limpiar_registro; rm -rf "${D:?}"; aislado "$BASH_REAL" "$GUIONES/captura-pantalla.sh" "$@" >/dev/null 2>"$T/err"; }
pasos_dados() { local a b _; while read -r a b _; do [[ $a == pedir ]] && printf '%s ' "$b" || printf '%s ' "$a"; done < "$REG"; }

pedir 0
capturar monitor "$D/"; igual "monitor: rc" 0 "$?"
igual "ocultar, capturar, devolver y avisar, en ese orden" \
    "ocultar-popups-captura hyprshot mostrar-popups-captura notify-send " "$(pasos_dados)"
contiene "monitor activo, sin el aviso de hyprshot" '^hyprshot -s -m output -m active -o ' "$(registro)"
contiene "aviso con miniatura y ubicación (ruta con espacios)" \
    "captura.guardada -u normal -i $D/[0-9-]+_[[:alnum:]]+_hyprshot.png -h string:x-gigishell-archivo:$D/" "$(registro)"

capturar region "$D"
igual "región: no oculta nada" "hyprshot notify-send " "$(pasos_dados)"

: > "$T/cancelada"
# Dejar la captura anterior en el destino y fijar el reloj.
falso date 'echo 2026-01-01-000000'
mkdir -p "$D"
printf 'png anterior' > "$D/2026-01-01-000000_hyprshot.png"
limpiar_registro
aislado "$BASH_REAL" "$GUIONES/captura-pantalla.sh" region "$D"
igual "cancelada con Escape: rc" 0 "$?"
igual "cancelada: sin aviso" "hyprshot " "$(pasos_dados)"
capturar monitor "$D"
igual "captura fallida: los popups vuelven" "ocultar-popups-captura hyprshot mostrar-popups-captura " "$(pasos_dados)"
rm "$T/cancelada"

# Región y monitor: la imagen llega después de que hyprshot termine.
: > "$T/tardia"
capturar region "$D"
igual "región tardía: se avisa igualmente" "hyprshot notify-send " "$(pasos_dados)"
capturar monitor "$D"
igual "monitor tardío: los popups esperan a la imagen" \
    "ocultar-popups-captura hyprshot mostrar-popups-captura notify-send " "$(pasos_dados)"
archivos=("$D/"*_hyprshot.png)
[[ -s "${archivos[0]}" ]] || fallo "la captura tardía se ha perdido"
rm "$T/tardia"

# Solapadas: ninguna espera a la otra y los popups vuelven una vez, tras la última.
rm -rf "${D:?}"
: > "$T/lenta"
limpiar_registro
aislado "$BASH_REAL" "$GUIONES/captura-pantalla.sh" monitor "$D" &
primera=$!
aislado "$BASH_REAL" "$GUIONES/captura-pantalla.sh" monitor "$D" &
segunda=$!
wait "$primera" && wait "$segunda" || fallo "falló una captura concurrente"
rm "$T/lenta"
sin_avisos=$(pasos_dados | sed 's/notify-send //g')
veces "las dos se ocultan" 2 '^pedir ocultar' "$(registro)"
veces "los popups vuelven una sola vez" 1 '^pedir mostrar' "$(registro)"
contiene "y después de las dos capturas" 'hyprshot mostrar-popups-captura $' "$sin_avisos"
archivos=("$D/"*_hyprshot.png)
igual "dos archivos en el mismo segundo" 2 "${#archivos[@]}"

: > "$T/muerte"
capturar monitor "$D"
contiene "si el script muere a medias, devuelve los popups" 'pedir mostrar-popups-captura' "$(registro)"
rm "$T/muerte"

pedir 1
capturar monitor "$D"
igual "sin AGS se captura igual y no se pide nada más" "ocultar-popups-captura hyprshot notify-send " "$(pasos_dados)"

capturar otro "$D"; igual "modo desconocido" 2 "$?"
igual "no captura" "" "$(registro)"
fin
