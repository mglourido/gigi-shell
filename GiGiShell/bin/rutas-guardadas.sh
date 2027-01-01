# shellcheck shell=bash
# Rutas de configuración que el usuario ha elegido por servicio, en el instalador o en Ajustes
# (`ags/servicios/sistema/rutasServicios.ts`). Requiere `config-xdg.sh`.

fichero_rutas_servicios() { printf '%s/gigishell/rutas-servicios.json\n' "$(xdg_config_usuario)"; }

# Imprime el directorio elegido, o nada si se detecta. Un JSON ilegible equivale a no haber elegido.
ruta_guardada_servicio() {
  local ruta
  ruta="$(jq -r --arg s "$1" '.[$s] | strings | select(startswith("/") and (test("[[:cntrl:]]") | not))' \
    "$(fichero_rutas_servicios)" 2>/dev/null)" || return 0
  while [[ "$ruta" == */ && "$ruta" != / ]]; do ruta="${ruta%/}"; done
  [[ -z "$ruta" ]] || printf '%s\n' "$ruta"
}

# guardar_ruta_servicio SERVICIO DIRECTORIO; vacío vuelve a la detección. Nunca pisa un JSON ilegible.
guardar_ruta_servicio() {
  local fichero temporal actual='{}'
  fichero="$(fichero_rutas_servicios)"
  [[ -s "$fichero" ]] && { actual="$(< "$fichero")" || return 1; }
  mkdir -p -- "${fichero%/*}" && temporal="$(mktemp -- "$fichero.XXXXXX")" || return 1
  if jq --arg s "$1" --arg r "$2" \
       'if type != "object" then error("no es un objeto") elif $r == "" then del(.[$s]) else .[$s] = $r end' \
       <<< "$actual" > "$temporal" && mv -f -- "$temporal" "$fichero"; then
    return 0
  fi
  rm -f -- "$temporal"
  return 1
}
