#!/usr/bin/env bash
# Un cambio en cualquier script Bash debe seguir siendo parseable, aunque no tenga un test directo.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
utilidades find sort

mapfile -d '' scripts < <(find "$RAIZ" -type f -name '*.sh' ! -path "$RAIZ/tests/*" -print0 | sort -z)
(( ${#scripts[@]} > 0 )) || { echo "FALLO: no se encontraron scripts de producción"; exit 1; }

for script in "${scripts[@]}"; do
    "$BASH_REAL" -n "$script" 2>"$T/error" || fallo "sintaxis: ${script#"$RAIZ"/}" "$(< "$T/error")"
done

echo "${#scripts[@]} scripts de producción revisados."
fin
