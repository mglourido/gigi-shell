#!/usr/bin/env bash
# disk-monitor.sh: parseo de `df`, agrupación y marca. El umbral y la marca compartida con AGS
# ya los cubre tests/ags/servicios/disco/alerta.test.ts.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat tail mkdir rm grep
anotar notify-send
falso df "cat '$T/df'"
G=$(( 1024 * 1024 * 1024 ))
MARCA=$CASA/.cache/gigishell/disco-avisos

df_con() {   # «dispositivo|montaje|libre en GiB» …
    echo 'Filesystem Mounted on 1B-blocks Avail' > "$T/df"
    local f dev mnt libre
    for f in "$@"; do
        IFS='|' read -r dev mnt libre <<< "$f"
        printf '%-12s %-28s %15s %15s\n' "$dev" "$mnt" $(( 100 * G )) $(( libre * G )) >> "$T/df"
    done
}
correr() { limpiar_registro; aislado "$BASH_REAL" "$GUIONES/disk-monitor.sh" >/dev/null 2>"$T/err"; registro; }

df_con '/dev/falso1|/run/media/ana/Disco de fotos|1'
salida=$(correr)
contiene "punto de montaje con espacios" 'libres en /run/media/ana/Disco de fotos\.' "$salida"
contiene "y su marca entera" $'^[0-9]+\t/run/media/ana/Disco de fotos$' "$(cat "$MARCA")"
igual "no repite dentro de la espera" "" "$(correr)"

rm -f "${MARCA:?}"; df_con '/dev/falso1|/|1' '/dev/falso2|/datos|2'
salida=$(correr)
veces "dos discos, un solo aviso" 1 '^notify-send' "$salida"
contiene "título agrupado" '2 discos casi llenos' "$salida"

printf '%s\t/\n' $(( EPOCHSECONDS + 999999 )) > "$MARCA"; df_con '/dev/falso1|/|1'
contiene "una marca del futuro no silencia" 'libres en /\.' "$(correr)"
printf '%s\t/\n' $(( EPOCHSECONDS - 7 * 3600 )) > "$MARCA"
contiene "pasadas seis horas vuelve a avisar" 'libres en /\.' "$(correr)"
echo 'esto no es una marca' > "$MARCA"
contiene "marca corrupta" 'libres en /\.' "$(correr)"

df_con '/dev/falso1|/|50'; correr >/dev/null
igual "disco liberado: pierde la marca" "" "$(cat "$MARCA")"
printf 'Filesystem Mounted on 1B-blocks Avail\nbasura - - -\n' > "$T/df"
igual "salida inesperada de df: sin avisos" "" "$(correr)"
fin
