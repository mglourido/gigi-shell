#!/usr/bin/env bash
# Uso: `bin/rust-al-dia.sh <crate>` (0 si está al día; 1 si necesita instalarse).
# Compara fechas de fuentes y binario; los binarios ausentes o fallidos quedan pendientes.
set -euo pipefail

CRATE="${1:?Uso: rust-al-dia.sh <crate>}"
cd "$(dirname "$(readlink -f "$0")")/.."
[[ -f "$CRATE/instalar.sh" ]] || exit 1

fuentes=("$CRATE" bin/rust-optimizacion.sh)
case "$CRATE" in
  guardian)
    binario=/usr/local/bin/gigishell-guardian
    fuentes+=(system/guardian)
    categorias=/usr/local/share/gigishell-guardian/categorias.json
    unidad=/etc/systemd/system/gigishell-guardian.service
    otros=("$categorias" "$unidad") ;;
  notif-respaldo)
    binario="$HOME/.local/bin/gigishell-notif-respaldo"
    servicio="${XDG_DATA_HOME:-$HOME/.local/share}/dbus-1/services/org.freedesktop.Notifications.service"
    otros=("$servicio") ;;
  *)
    binario="$HOME/.local/bin/gigishell-$CRATE"
    otros=() ;;
esac
for f in "$binario" "${otros[@]}"; do [[ -s "$f" ]] || exit 1; done
if [[ "$CRATE" == notif-respaldo ]]; then
  esperado="$(printf '[D-BUS Service]\nName=org.freedesktop.Notifications\nExec=%s' "$binario")"
  [[ "$(< "$servicio")" == "$esperado" ]] || exit 1
fi
if [[ "$CRATE" == guardian ]]; then
  cmp -s guardian/categorias.json "$categorias" || exit 1
  esperado="$(sed "s/__UID__/$(id -u)/" system/guardian/gigishell-guardian.service)"
  [[ "$(< "$unidad")" == "$esperado" ]] || exit 1
fi

# La elección de CPU nativa y el modelo de CPU: install.sh solo reescribe el fichero si cambian.
conf="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/compilacion-rust.conf"
[[ -e "$conf" ]] && fuentes+=("$conf")

nuevos="$(find "${fuentes[@]}" -type f ! -name '*.md' -newer "$binario" -print -quit)" || exit 1
[[ -z "$nuevos" ]]
