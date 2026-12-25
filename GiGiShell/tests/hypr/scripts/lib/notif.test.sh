#!/usr/bin/env bash
# lib/notif.sh: identidad y remitente de cada aviso. Todo id del catálogo tiene que ser válido
# (uno inválido sale sin identidad y no se puede configurar) y tener remitente.
# shellcheck source=../_aislado.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
utilidades cat jq grep
anotar notify-send
printf 'source %q\nfor id in "$@"; do notificar "$id" "Título" "cuerpo"; done\n' "$LIB/notif.sh" > "$T/driver.sh"
emitir() { limpiar_registro; aislado "$BASH_REAL" "$T/driver.sh" "$@" 2>"$T/err"; registro; }

mapfile -t ids < <(jq -r '.categorias[].avisos[].id' "$RAIZ/ags/config/avisos-sistema.json")
(( ${#ids[@]} > 20 )) || fallo "no se han leído los ids del catálogo (${#ids[@]})"
salida=$(emitir "${ids[@]}")
igual "ningún id del catálogo es inválido" "" "$(cat "$T/err")"
# Los que emiten los scripts (los de AGS no pasan por aquí) tienen remitente propio.
mapfile -t de_scripts < <(jq -r '.categorias[].avisos[] | select(.origen | test("\\.sh")) | .id' "$RAIZ/ags/config/avisos-sistema.json")
(( ${#de_scripts[@]} > 10 )) || fallo "no se han leído los avisos de los scripts (${#de_scripts[@]})"
while IFS= read -r linea; do
    [[ "$linea" == *" -a "* ]] || fallo "id sin remitente" "$linea"
done <<< "$(emitir "${de_scripts[@]}")"

for par in bateria.baja:Batería ram.baja:Memoria kernel.oom:Memoria kernel.otro:Hardware \
           archivos.actualizacion:Sistema archivos.critico:Seguridad kernel.modulo-sin-firmar:Seguridad; do
    contiene "remitente de ${par%:*}" "-a ${par#*:} .*event:${par%:*} " "$(emitir "${par%:*}")"
done

for malo in 'con espacio' 'Mayus.X' 'a..b' '' 'x";y'; do
    salida=$(emitir "$malo")
    contiene "id inválido «$malo»: el aviso sale igual" 'source:system.*Título' "$salida"
    no_contiene "y sin identidad" 'x-gigishell-event' "$salida"
done
fin
