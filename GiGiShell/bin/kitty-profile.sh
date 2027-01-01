#!/usr/bin/env bash
# Selecciona el perfil de rendimiento de Kitty para esta máquina.
# Los perfiles se versionan; active-profile.conf es un symlink local ignorado.
set -euo pipefail

KITTY_DIR="${KITTY_CONFIG_DIRECTORY:-${XDG_CONFIG_HOME:-$HOME/.config}/kitty}"
PROFILES_DIR="$KITTY_DIR/profiles"
SELECTOR="$KITTY_DIR/active-profile.conf"
CONFIG="$KITTY_DIR/kitty.conf"

SUMINISTROS=/sys/class/power_supply
# shellcheck source=../hypr/scripts/lib/bateria.sh
source "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../hypr/scripts/lib/bateria.sh"
# shellcheck source=lib/perfiles.sh
source "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/lib/perfiles.sh"

usage() {
  printf '%s\n' 'uso: kitty-profile.sh [auto|<perfil>|list|current|status]'
  printf '%s\n' 'auto elige según la batería. list enumera los perfiles y current devuelve el nombre activo.'
}

die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

validate_config() {
  command -v kitty >/dev/null 2>&1 || die "falta el comando kitty"
  KITTY_VALIDATE_CONFIG="$CONFIG" kitty +runpy '
import os
from kitty.config import load_config

bad_lines = []
load_config(os.environ["KITTY_VALIDATE_CONFIG"], accumulate_bad_lines=bad_lines)
if bad_lines:
    for bad_line in bad_lines:
        print(bad_line, file=__import__("sys").stderr)
    raise SystemExit(1)
' >/dev/null
}

action="${1:-auto}"
case "$action" in
  -h|--help)
    usage
    exit 0
    ;;
  list)
    listar_perfiles "$PROFILES_DIR" conf
    exit
    ;;
  current)
    perfil_del_selector "$SELECTOR" "$PROFILES_DIR" conf
    exit
    ;;
  status)
    if profile="$(perfil_del_selector "$SELECTOR" "$PROFILES_DIR" conf)"; then
      printf 'Perfil de Kitty activo: %s (%s)\n' "$profile" "$SELECTOR"
      exit 0
    fi
    die "no hay un perfil de Kitty válido activo en $SELECTOR"
    ;;
  auto)
    profile="$(perfil_automatico "$PROFILES_DIR" conf)" \
      || die "no hay un perfil automático para $PROFILES_DIR; consulta list y elige uno"
    ;;
  *)
    nombre_perfil_valido "$action" && [[ -f "$PROFILES_DIR/$action.conf" ]] \
      || die "perfil desconocido: $action (consulta list)"
    profile="$action"
    ;;
esac

[[ -f "$CONFIG" ]] || die "falta $CONFIG"
[[ -f "$PROFILES_DIR/$profile.conf" ]] || die "falta $PROFILES_DIR/$profile.conf"
if [[ -e "$SELECTOR" && ! -L "$SELECTOR" ]]; then
  die "$SELECTOR existe y no es un symlink; no lo sobrescribo"
fi

mkdir -p "$KITTY_DIR"
temporary="$KITTY_DIR/.active-profile.conf.$$"
selector_previous=
[[ -L "$SELECTOR" ]] && selector_previous="$(readlink "$SELECTOR")"
rollback_selector() {
  local result=$?
  trap - EXIT
  rm -f "$temporary"
  if ((result != 0)); then
    if [[ -n "$selector_previous" ]]; then
      ln -s "$selector_previous" "$temporary"
      mv -Tf "$temporary" "$SELECTOR"
    else
      rm -f "$SELECTOR"
    fi
  fi
  exit "$result"
}
trap rollback_selector EXIT
ln -s "profiles/$profile.conf" "$temporary"
mv -Tf "$temporary" "$SELECTOR"
validate_config
trap - EXIT

printf 'Perfil de Kitty activo: %s\n' "$profile"
printf 'Recarga Kitty con Ctrl+Shift+F5 o abre una ventana nueva.\n'
