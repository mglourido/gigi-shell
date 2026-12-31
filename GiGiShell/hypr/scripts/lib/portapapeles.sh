# shellcheck shell=bash

preferencia_portapapeles_es() {
    local clave="$1" valor="$2"
    local preferencias="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/preferences.json"
    [[ -f "$preferencias" ]] || return 1

    if command -v jq >/dev/null 2>&1; then
        jq -e --arg clave "$clave" --argjson valor "$valor" \
            '.[$clave] == $valor' "$preferencias" >/dev/null 2>&1
    else
        grep -Eq "\"$clave\"[[:space:]]*:[[:space:]]*$valor[[:space:]]*([,}]|$)" "$preferencias"
    fi
}

restaurar_entrada_portapapeles() (
    local entrada="$1" contenido
    # Un fichero temporal privado conserva el contenido binario y permite
    # comprobar decode antes de que wl-copy sustituya la selección activa.
    contenido=$(mktemp "${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}}/gigishell-clipboard.XXXXXX") || exit 1
    trap 'rm -f -- "$contenido"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    printf '%s\n' "$entrada" | cliphist decode > "$contenido" || exit 1
    wl-copy < "$contenido"
)
