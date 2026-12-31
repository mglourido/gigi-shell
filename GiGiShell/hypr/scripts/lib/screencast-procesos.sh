# shellcheck shell=bash

GRABADORES=(wf-recorder gpu-screen-recorder wl-screenrec obs)
PATRON_GRABADORES="(^|/)($(IFS='|'; printf '%s' "${GRABADORES[*]}"))([[:space:]]|$)"

# Un pgrep por sondeo, incluso para nombres que desbordan los 15 bytes de comm.
# Confirmar el primer argumento evita contar nombres encontrados en otros argumentos.
fuentes_grabadores() {
    local pid ejecutable grabador
    local -A vistos=()
    estado_grabadores=""
    while IFS= read -r pid; do
        if { IFS= read -r -d '' ejecutable < "/proc/$pid/cmdline"; } 2>/dev/null; then
            ejecutable=${ejecutable##*/}
            [[ -n "$ejecutable" ]] && vistos["$ejecutable"]=1
        fi
    done < <(pgrep -f "$PATRON_GRABADORES" 2>/dev/null)

    for grabador in "${GRABADORES[@]}"; do
        if [[ ${vistos[$grabador]:-} ]]; then
            [[ -n "$estado_grabadores" ]] && estado_grabadores+=$'\n'
            estado_grabadores+="record"$'\t'"$grabador"
        fi
    done
    return 0
}
