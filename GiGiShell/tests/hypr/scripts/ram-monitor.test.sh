#!/usr/bin/env bash
# ram-monitor.sh: parseo de meminfo e histéresis del aviso.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat jq rm grep
anotar notify-send
copiar ram-monitor.sh '< /proc/meminfo' "< $T/meminfo"
espera_por_pasos

meminfo() {   # MB disponibles
    printf 'MemTotal:       16777216 kB\nMemFree:          100 kB\nMemAvailable:   %s kB\nBuffers: 1 kB\n' $(( $1 * 1024 ))
}
guiones=()
for mb in 2049 2048 500 3071 3072 2048; do
    meminfo "$mb" > "$T/mem-$mb"
    guiones+=("cat '$T/mem-$mb' > '$T/meminfo'")
done
meminfo 8000 > "$T/meminfo"
pasos "${guiones[@]}"
aislado "$BASH_REAL" "$COPIA" >/dev/null 2>"$T/err"
salida=$(registro)
igual "avisa al llegar a 2048, no repite ni oscila y rearma en 3072" \
    "ram.baja ram.normalizada ram.baja" "$(eventos)"
contiene "cifras del aviso" 'RAM muy baja: 2048MB disponibles 16GB totales, 87% en uso' "$salida"
contiene "normalizada a 3072, no antes" 'RAM normalizada 3072MB' "$salida"
contiene "con margen sondea cada 30 s" '^espera 30$' "$salida"
contiene "cerca del umbral, cada 10 s" '^espera 10$' "$salida"

echo '{"ramMonitor":false}' > "$CASA/.config/gigishell/preferences.json"
limpiar_registro; aislado "$BASH_REAL" "$COPIA" >/dev/null 2>&1
igual "desactivado en Ajustes: sale sin sondear" "" "$(registro)"
fin
