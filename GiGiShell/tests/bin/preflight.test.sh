#!/usr/bin/env bash
# preflight.sh: este checkout pasa la validación, y uno incompleto no.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
utilidades bash dirname find sed grep sort python3 jq
falso git 'exit 1'

SALIDA=$(TOPE=60 aislado "$BASH_REAL" "$RAIZ/bin/preflight.sh" 2>&1); rc=$?
igual "checkout completo" "0 " "$rc $(grep '^ERROR' <<< "$SALIDA")"
# Un árbol sin nada salvo dos scripts rotos fuera de `scripts/`, uno de ellos sin `.sh`.
mkdir -p "$T/vacio/system"
echo 'if' > "$T/vacio/system/roto.sh"
printf '#!/usr/bin/env bash\nif\n' > "$T/vacio/gancho"
chmod +x "$T/vacio/gancho"
SALIDA=$(aislado GIGISHELL="$T/vacio" "$BASH_REAL" "$RAIZ/bin/preflight.sh" 2>&1); rc=$?
igual "checkout vacío: falla" 1 "$rc"
contiene "y nombra lo que falta" '^ERROR +falta install\.sh$' "$SALIDA"
contiene "analiza la sintaxis en cualquier carpeta" '^ERROR +sintaxis Bash: system/roto\.sh$' "$SALIDA"
contiene "y la del shell sin extensión" '^ERROR +sintaxis Bash: gancho$' "$SALIDA"

# El instalador y preflight comparten la misma comprobación.
source "$RAIZ/bin/lib/iconos-workspace.sh"
mkdir -p "$T/config"
printf '{"editor":"G"}\n' > "$T/config/app_icons.json"
SALIDA=$(validar_iconos_workspace "$T/config"); rc=$?
igual "sin mapa de tamaños" 1 "$rc"
contiene "nombra el mapa de tamaños" 'tamanos_iconos\.json' "$SALIDA"
printf '[]\n' > "$T/config/tamanos_iconos.json"
SALIDA=$(validar_iconos_workspace "$T/config"); rc=$?
igual "tamaños con forma incorrecta" 1 "$rc"
printf '{}\n' > "$T/config/tamanos_iconos.json"
validar_iconos_workspace "$T/config" || fallo "el mapa de tamaños puede estar vacío"
printf '{"editor":"20"}\n' > "$T/config/tamanos_iconos.json"
validar_iconos_workspace "$T/config" || fallo "el shell acepta un tamaño escrito como texto"
printf '{"editor":"grande"}\n' > "$T/config/tamanos_iconos.json"
SALIDA=$(validar_iconos_workspace "$T/config"); rc=$?
igual "un tamaño ilegible solo avisa" 2 "$rc"
printf '{}\n' > "$T/config/tamanos_iconos.json"
printf '{}\n' > "$T/config/app_icons.json"
SALIDA=$(validar_iconos_workspace "$T/config"); rc=$?
igual "un mapa de glifos vacío avisa" 2 "$rc"
contiene "nombra el mapa de glifos" 'app_icons\.json' "$SALIDA"

# `--installed` compara las constantes del binario de brillo con las que lee del TypeScript:
# si ese código cambia de forma, la lectura sale vacía y avisaría siempre.
GIGISHELL=$RAIZ
eval "$(grep -E '^ +ts_(floor|salto)=' "$RAIZ/bin/preflight.sh")"
contiene "lee DIM_FLOOR de atenuacion.ts" '^0\.[0-9]+$' "${ts_floor:-}"
contiene "lee el salto de puentes.ts" '^0\.[0-9]+$' "${ts_salto:-}"
fin
