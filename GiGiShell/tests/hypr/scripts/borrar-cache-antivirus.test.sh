#!/usr/bin/env bash
# Pruebas de borrar-cache-antivirus.sh: bash tests/hypr/scripts/borrar-cache-antivirus.test.sh
# Contrato: borra solo sus cachés, y nunca con eventd vivo. /proc y eventd son falsos.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash tr cat rm sleep
falso pgrep 'exit 1'
falso setsid "echo \"setsid \$*\" >> '$REG'"
CACHE=$CASA/.cache/gigishell
mkdir -p "$CACHE" "$CASA/.local/bin" "$T/proc"
printf '#!%s\n' "$BASH_REAL" > "$CASA/.local/bin/gigishell-eventd"; chmod +x "$CASA/.local/bin/gigishell-eventd"
copiar borrar-cache-antivirus.sh '"/proc/$supervisor/comm"' "\"$T/proc/\$supervisor/comm\""
SUYOS=(download-index download-hashes download-reintentos.json firmas-auto)
sembrar() {
    local f
    for f in "${SUYOS[@]}" clamav-x.sha256 otra-cosa; do : > "$CACHE/$f"; done
    : > "$RUN/gigishell-eventd-lote.1"; : > "$RUN/ajeno"
    limpiar_registro
}
quedan() { local f n=0; for f in "${SUYOS[@]}"; do [[ -e $CACHE/$f ]] && n=$((n + 1)); done; echo $n; }
# La shell de pruebas recoge al hijo cuando muere, incluso donde PID 1 no recoge huérfanos.
proceso() {
    "$BASH_REAL" -c "$1 exec sleep 20" >/dev/null 2>&1 &
    pid=$!
}
como() { mkdir -p "$T/proc/$1"; echo "$2" > "$T/proc/$1/comm"; echo "$1" > "$RUN/gigishell-eventd.pid"; }

sembrar; aislado "$COPIA"; igual "parado: código" 0 $?
igual "borra sus cachés" 0 "$(quedan)"
[[ -e $CACHE/clamav-x.sha256 && -e $CACHE/otra-cosa && -e $RUN/ajeno ]] || fallo "no toca nada más"
[[ ! -e $RUN/gigishell-eventd-lote.1 ]] || fallo "borra la lista del lote"
igual "parado: no lo resucita" "" "$(registro)"

# Con una caché personalizada, solo se limpian sus entradas y los lotes de esa sesión.
sembrar
mkdir -p "$T/xdg/gigishell"
for f in "${SUYOS[@]}" ajeno; do : > "$T/xdg/gigishell/$f"; done
: > "$T/xdg/gigishell/gigishell-eventd-lote.2"
aislado XDG_CACHE_HOME="$T/xdg" XDG_RUNTIME_DIR= "$COPIA"
igual "XDG sin runtime: limpia la caché y el lote del respaldo" "$T/xdg/gigishell/ajeno" "$(echo "$T/xdg/gigishell/"*)"
igual "conserva los cuatro archivos del HOME" 4 "$(quedan)"

# El pid del cerrojo lo ha heredado otro programa: ni se mata ni cuenta como eventd.
proceso ''; como "$pid" firefox; sembrar; aislado "$COPIA"
kill -0 "$pid" 2>/dev/null || fallo "no mata un proceso ajeno"
igual "ni relanza" "" "$(registro)"
kill "$pid" 2>/dev/null

proceso ''; como "$pid" gigishell-event; sembrar; aislado "$COPIA"; igual "vivo: código" 0 $?
kill -0 "$pid" 2>/dev/null && fallo "para eventd"
contiene "y lo relanza" "^setsid -f $CASA/.local/bin/gigishell-eventd\$" "$(registro)"
igual "con las cachés borradas" 0 "$(quedan)"

proceso 'trap "" TERM;'; como "$pid" gigishell-event; sembrar
copiar borrar-cache-antivirus.sh '"/proc/$supervisor/comm"' "\"$T/proc/\$supervisor/comm\"" 'ESPERA_MAX_DS=50' 'ESPERA_MAX_DS=5'
sleep 0.3
aislado "$COPIA" 2>/dev/null; igual "no muere: código" 1 $?
igual "no muere: no se borra nada" 4 "$(quedan)"
kill -9 "$pid" 2>/dev/null
wait "$pid" 2>/dev/null || true
fin
