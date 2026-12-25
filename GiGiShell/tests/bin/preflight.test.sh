#!/usr/bin/env bash
# preflight.sh: este checkout pasa la validación, y uno incompleto no.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
utilidades bash dirname find sed grep sort python3 jq
falso git 'exit 1'

SALIDA=$(TOPE=60 aislado "$BASH_REAL" "$RAIZ/bin/preflight.sh" 2>&1); rc=$?
igual "checkout completo" "0 " "$rc $(grep '^ERROR' <<< "$SALIDA")"
mkdir -p "$T/vacio"
SALIDA=$(aislado GIGISHELL="$T/vacio" "$BASH_REAL" "$RAIZ/bin/preflight.sh" 2>&1); rc=$?
igual "checkout vacío: falla" 1 "$rc"
contiene "y nombra lo que falta" '^ERROR +falta install\.sh$' "$SALIDA"

# `--installed` compara las constantes del binario de brillo con las que lee del TypeScript:
# si ese código cambia de forma, la lectura sale vacía y avisaría siempre.
GIGISHELL=$RAIZ
eval "$(grep -E '^ +ts_(floor|salto)=' "$RAIZ/bin/preflight.sh")"
contiene "lee DIM_FLOOR de atenuacion.ts" '^0\.[0-9]+$' "${ts_floor:-}"
contiene "lee el salto de puentes.ts" '^0\.[0-9]+$' "${ts_salto:-}"

# Los helpers que se instalan como root quedan fuera de la comprobación de sintaxis de preflight.
for f in "$RAIZ"/system/*/*.sh; do
    bash -n "$f" || fallo "sintaxis: ${f#"$RAIZ"/}"
done
fin
