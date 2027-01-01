# shellcheck shell=bash
# El catálogo de cada aplicación son los fragmentos de su directorio profiles/.
nombre_perfil_valido() {
  [[ "$1" =~ ^[a-z0-9][a-z0-9_-]*$ && ! "$1" =~ ^(auto|conservar|list|current|status)$ ]]
}

listar_perfiles() {
  local directorio="$1" extension="$2" archivo nombre
  for archivo in "$directorio"/*."$extension"; do
    [[ -f "$archivo" ]] || continue
    nombre=${archivo##*/}
    nombre=${nombre%."$extension"}
    if nombre_perfil_valido "$nombre"; then
      printf '%s\n' "$nombre"
    fi
  done
}

perfil_del_selector() {
  local selector="$1" directorio="$2" extension="$3" destino nombre
  [[ -L "$selector" ]] && destino="$(readlink -e -- "$selector")" && [[ -f "$destino" ]] || return 1
  while IFS= read -r nombre; do
    if [[ "$destino" == "$(readlink -e -- "$directorio/$nombre.$extension")" ]]; then
      printf '%s\n' "$nombre"
      return
    fi
  done < <(listar_perfiles "$directorio" "$extension")
  return 1
}

perfil_automatico() {
  local directorio="$1" extension="$2" preferido alternativo
  local -a perfiles
  if buscar_baterias; then
    preferido=laptop alternativo=desktop
  else
    preferido=desktop alternativo=laptop
  fi
  if [[ -f "$directorio/$preferido.$extension" ]]; then
    printf '%s\n' "$preferido"
  elif [[ -f "$directorio/$alternativo.$extension" ]]; then
    printf '%s\n' "$alternativo"
  else
    mapfile -t perfiles < <(listar_perfiles "$directorio" "$extension")
    (( ${#perfiles[@]} == 1 )) || return 1
    printf '%s\n' "${perfiles[0]}"
  fi
}
