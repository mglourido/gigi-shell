#!/usr/bin/env bash
# La comprobación y la restauración ocurren dentro de la misma llamada de sudo.
set -euo pipefail

origen="$1" destino="$2"
export LC_ALL=C
[[ "$destino" == /*/gigishell-* && ! -L "$destino" && ( ! -e "$destino" || -f "$destino" ) ]]
visudo -cf "$origen" >/dev/null
mkdir -p -- "${destino%/*}"
exec {bloqueo}< "${destino%/*}"
flock -x "$bloqueo"
temporal="$(mktemp -d -- "${destino%/*}/.gigishell-sudoers.XXXXXX")"
restaurar=0 anterior=0
limpiar() {
  if (( restaurar )); then
    if (( anterior )); then
      mv -fT -- "$temporal/anterior" "$destino" || return 1
    else
      rm -f -- "$destino" || return 1
    fi
  fi
  rm -rf -- "$temporal"
}
trap limpiar EXIT
trap 'exit 1' HUP INT TERM
if [[ -f "$destino" ]]; then
  cp -p -- "$destino" "$temporal/anterior"
  anterior=1
fi
install -o root -g root -m440 -- "$origen" "$temporal/regla"
restaurar=1
mv -fT -- "$temporal/regla" "$destino"
# Un archivo ajeno con otros permisos da error, pero no impide que sudo lea esta regla: decide
# que visudo la nombre como válida. Con un error de sintaxis no nombra ninguna y se restaura.
activos="$(visudo -c)" || true
while IFS= read -r archivo; do
  if [[ "$archivo" -ef "$destino" ]]; then
    restaurar=0
    exit 0
  fi
done < <(sed -n 's/: parsed OK$//p' <<< "$activos")
exit 1
