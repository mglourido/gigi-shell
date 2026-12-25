#!/usr/bin/env bash
# estado-juegos.sh: la consulta pública. Imprime true/false, 0 = sí, 1 = no, 2 = mal uso.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
ESTADO=$CASA/.config/gigishell/runtime-state.json
consultar() { local s; s=$(aislado "$BASH_REAL" "$GUIONES/estado-juegos.sh" "$@" 2>/dev/null); echo "$? $s"; }

igual "sin AGS" "1 false" "$(consultar)"
echo "{\"gaming\":true,\"gameFocused\":false,\"lastGameFocus\":1,\"gameScanner\":true,\"pid\":$$}" > "$ESTADO"
igual "abiertos por defecto" "0 true" "$(consultar)"
igual "foco" "1 false" "$(consultar foco)"
igual "reciente: perdió el foco hace mucho" "1 false" "$(consultar reciente)"
igual "escaner" "0 true" "$(consultar escaner)"
igual "consulta desconocida" "2 " "$(consultar otra)"
igual "argumentos de más" "2 " "$(consultar foco otra)"
fin
