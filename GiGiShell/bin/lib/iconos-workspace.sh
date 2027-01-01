# shellcheck shell=bash
# Ambos mapas se importan al cargar AGS. Escribe el primer problema del checkout y devuelve:
#   1  falta un mapa o no es un objeto JSON: el shell no se puede empaquetar o no tiene el mapa
#   2  el mapa carga, pero el shell ignorará algo de su contenido (aviso, no error)
validar_iconos_workspace() {
  local config="$1" fichero filtro problema=""
  for fichero in app_icons.json tamanos_iconos.json; do
    if [[ ! -s "$config/$fichero" ]]; then
      printf 'falta o está vacío %s\n' "$config/$fichero"
      return 1
    fi
    command -v jq >/dev/null 2>&1 || continue
    if ! jq -es 'length == 1 and (.[0] | type == "object")' "$config/$fichero" >/dev/null 2>&1; then
      printf '%s no contiene un mapa válido\n' "$config/$fichero"
      return 1
    fi
    case "$fichero" in
      app_icons.json) filtro='length > 0 and all(.[]; type == "string")' ;;
      # El shell convierte con Number(): "20" vale igual que 20.
      tamanos_iconos.json) filtro='all(.[]; type == "number" or (type == "string" and (tonumber? // null) != null))' ;;
    esac
    [[ -n "$problema" ]] || jq -e "$filtro" "$config/$fichero" >/dev/null 2>&1 \
      || problema="$config/$fichero no tiene entradas o alguna tiene un tipo inesperado"
  done
  [[ -z "$problema" ]] || { printf '%s\n' "$problema"; return 2; }
}
