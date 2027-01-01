# shellcheck shell=bash
# Directorios globales de aplicaciones en el orden de búsqueda de la sesión.
XDG_BASE_PREDETERMINADA=/etc/xdg
IFS=: read -r -a directorios_config_xdg <<< "${XDG_CONFIG_DIRS:-$XDG_BASE_PREDETERMINADA}"

xdg_config_usuario() {
  local dir="${XDG_CONFIG_HOME:-}"
  if [[ "$dir" == /* ]]; then
    printf '%s\n' "$dir"
  else
    printf '%s\n' "$HOME/.config"
  fi
}

xdg_zdotdir() {
  local config dir
  config="$(xdg_config_usuario)"
  dir="${ZDOTDIR:-${config%/}/zsh}"
  printf '%s\n' "${dir%/}"
}

xdg_datos_usuario() {
  local dir="${XDG_DATA_HOME:-}"
  if [[ "$dir" == /* ]]; then
    printf '%s\n' "$dir"
  else
    printf '%s\n' "$HOME/.local/share"
  fi
}

xdg_usa_base_predeterminada() {
  local dir predeterminada
  predeterminada="$(readlink -m -- "$XDG_BASE_PREDETERMINADA")"
  for dir in "${directorios_config_xdg[@]}"; do
    [[ "$dir" == /* ]] || continue
    [[ "$(readlink -m -- "$dir")" == "$predeterminada" ]] && return 0
  done
  return 1
}

xdg_buscar_config_global() {
  local nombre="$1" dir
  for dir in "${directorios_config_xdg[@]}"; do
    [[ "$dir" == /* ]] || continue
    if [[ -f "${dir%/}/$nombre" && -r "${dir%/}/$nombre" ]]; then
      printf '%s\n' "${dir%/}/$nombre"
      return 0
    fi
  done
  return 1
}
