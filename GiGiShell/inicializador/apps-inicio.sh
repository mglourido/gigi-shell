#!/bin/bash
# Ejecuta la lista de apps una vez por sesión. Diseño y opciones: docs/hyprland-modulos/inicio/apps-inicio.md.

set -u

CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/apps-inicio.json"
RETARDO_ENTRE=2

modo="arranque"
id_probar=""
case "${1-}" in
  --forzar) modo="forzar" ;;
  --probar) modo="probar"; id_probar="${2-}"; [ -n "$id_probar" ] || exit 2 ;;
  "") ;;
  *) echo "uso: apps-inicio.sh [--forzar | --probar <id>]" >&2; exit 2 ;;
esac

[ -r "$CONFIG" ] || exit 0
command -v jq >/dev/null 2>&1 || exit 0

# Sin runtime dir no se puede guardar la marca; se prioriza lanzar las apps.
marca=""
if [ "$modo" = "arranque" ] && [ -n "${XDG_RUNTIME_DIR-}" ]; then
    mkdir -p "$XDG_RUNTIME_DIR/gigishell" 2>/dev/null
    marca="$XDG_RUNTIME_DIR/gigishell/apps-inicio-${HYPRLAND_INSTANCE_SIGNATURE:-sin-sesion}.done"
    [ -e "$marca" ] && exit 0
fi

# Escapa el comando como literal Lua; `[[...]]` no sirve si contiene `]]`.
literal_lua() {
    printf "'%s'" "$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e "s/'/\\\\'/g")"
}

# Hyprland puede rechazar el dispatch y devolver código 0; validar también stdout.
dispatch_ok() {
    local salida
    salida=$(hyprctl dispatch "$@" 2>/dev/null) || return 1
    case "$salida" in ok*) return 0 ;; *) return 1 ;; esac
}

lanzar() {
    local cmd=$1 escritorio=$2 silencioso=$3
    local reglas="" literal
    literal=$(literal_lua "$cmd")

    if [ "$escritorio" -gt 0 ] 2>/dev/null; then
        reglas="$escritorio"
        [ "$silencioso" = "true" ] && reglas="$reglas silent"
    fi

    if [ -n "$reglas" ]; then
        dispatch_ok "hl.dsp.exec_cmd($literal, {workspace='$reglas'})" && return 0
    else
        dispatch_ok "hl.dsp.exec_cmd($literal)" && return 0
    fi

    setsid sh -c "$cmd" >/dev/null 2>&1 &
}

# Base64 conserva barras y tabuladores del comando al transportar cada entrada por líneas.
if [ "$modo" = "probar" ]; then
    filtro='if type != "object" then error("la raíz debe ser un objeto") else . end | (if (has("apps") | not) or .apps == null then [] elif (.apps | type) == "array" then .apps else error("apps debe ser una lista") end)[] | select((.id // "") == $id) | @base64'
else
    filtro='if type != "object" then error("la raíz debe ser un objeto") else . end | (if (has("apps") | not) or .apps == null then [] elif (.apps | type) == "array" then .apps else error("apps debe ser una lista") end)[] | select(.activo != false) | @base64'
fi

# Comprobar el resultado de jq antes del bucle evita marcar como lanzado un JSON inválido.
filas=$(jq -r --arg id "$id_probar" "$filtro" "$CONFIG" 2>/dev/null) || exit 0

primera=1
while IFS= read -r fila || [ -n "$fila" ]; do
    [ -n "$fila" ] || continue
    entrada=$(printf '%s' "$fila" | base64 -d 2>/dev/null) || continue

    cmd=$(printf '%s' "$entrada" | jq -r '.comando // ""')
    [ -n "$cmd" ] || continue
    escritorio=$(printf '%s' "$entrada" | jq -r 'if (.escritorio | type) == "number" then (.escritorio | floor) else 0 end')
    silencioso=$(printf '%s' "$entrada" | jq -r 'if .silencioso == true then "true" else "false" end')

    [ "$primera" -eq 1 ] || sleep "$RETARDO_ENTRE"
    primera=0
    lanzar "$cmd" "$escritorio" "$silencioso"
done <<< "$filas"

# Escribe la marca solo después de leer la lista correctamente.
[ -n "$marca" ] && : > "$marca"

exit 0
