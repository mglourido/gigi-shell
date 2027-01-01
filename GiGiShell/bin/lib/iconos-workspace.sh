# shellcheck shell=bash
# Ambos mapas se importan al cargar AGS. Devuelve el primer problema del checkout.
validar_iconos_workspace() {
  local config="$1" fichero filtro
  for fichero in app_icons.json tamanos_iconos.json; do
    if [[ ! -s "$config/$fichero" ]]; then
      printf 'falta o está vacío %s\n' "$config/$fichero"
      return 1
    fi
    command -v jq >/dev/null 2>&1 || continue
    case "$fichero" in
      app_icons.json) filtro='type == "object" and all(.[]; type == "string")' ;;
      tamanos_iconos.json) filtro='type == "object" and all(.[]; type == "number")' ;;
    esac
    if ! jq -es "length == 1 and (.[0] | $filtro)" "$config/$fichero" >/dev/null 2>&1; then
      printf '%s no contiene un mapa válido\n' "$config/$fichero"
      return 1
    fi
  done
}
