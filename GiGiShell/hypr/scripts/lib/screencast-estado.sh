# shellcheck shell=bash

# La primera publicación sustituye el estado de una sesión anterior.
ultimo="__unset__"
emitir() {
    local fuentes="$estado_portal"
    if [[ -n "$estado_grabadores" ]]; then
        [[ -n "$fuentes" ]] && fuentes+=$'\n'
        fuentes+="$estado_grabadores"
    fi
    [[ "$fuentes" == "$ultimo" ]] && return 0

    local temporal="$SALIDA.tmp.$$"
    if ! printf '%s' "$fuentes" | jq -Rs --argjson t "$(date +%s)" '
        split("\n") | map(select(length > 0) | split("\t") | {kind: .[0], app: .[1]})
        | {active: (length > 0), checkedAt: $t, sources: .}
    ' > "$temporal" || ! mv -fT -- "$temporal" "$SALIDA"; then
        rm -f -- "$temporal"
        return 1
    fi
    ultimo="$fuentes"
}
