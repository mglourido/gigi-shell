# shellcheck shell=bash

# Coincide con los directorios persistentes de CONF_PATHS en systemd. /run
# participa en la precedencia, pero nunca es un destino de instalación.
directorios_servicio() {
  case "$1" in
    udev|modulos|logind)
      local subdir
      case "$1" in
        udev) subdir=udev/rules.d ;;
        modulos) subdir=modules-load.d ;;
        logind) subdir=systemd/logind.conf.d ;;
      esac
      printf '%s/%s\n' /etc "$subdir" /run "$subdir" /usr/local/lib "$subdir" /usr/lib "$subdir"
      ;;
    sddm) printf '%s\n' /etc/sddm.conf.d ;;
    sudoers) printf '%s\n' "${directorios_sudoers[@]}" ;;
    kde|mime) printf '%s\n' "${directorios_config_xdg[@]}" ;;
  esac
}

# Los servicios leen estos archivos como root o como base global. Comprueba
# también los padres para que nadie pueda sustituir un directorio escribible.
directorio_administrado() {
  local dir="$1" uid modo
  while [[ "$dir" != / ]]; do
    if [[ -e "$dir" ]]; then
      [[ -d "$dir" ]] || return 1
      read -r uid modo < <(stat -Lc '%u %a' -- "$dir") || return 1
      [[ "$uid" == 0 && "$modo" =~ ^[0-7]{3,4}$ ]] && (( (8#$modo & 022) == 0 )) || return 1
    fi
    dir="${dir%/*}"
    dir="${dir:-/}"
  done
}

archivo_visto_por_servicio() {
  local servicio="$1" nombre="$2" dir candidato
  if [[ "$servicio" == kde || "$servicio" == mime ]]; then
    xdg_buscar_config_global "$nombre"
    return
  fi
  while IFS= read -r dir; do
    candidato="${dir%/}/$nombre"
    if [[ "$servicio" == sudoers ]]; then
      como_root_servicio test -e "$candidato" || como_root_servicio test -L "$candidato" || continue
    else
      [[ -e "$candidato" || -L "$candidato" ]] || continue
    fi
    printf '%s\n' "$candidato"
    return 0
  done < <(directorios_servicio "$servicio")
  return 1
}

# destino_servicio SERVICIO NOMBRE [DIRECTORIO]: dónde instalar el archivo. Un directorio pedido
# manda aunque el servicio no lo lea todavía; si no sirve, falla en vez de detectar otro, que
# dejaría una segunda copia donde el usuario no la espera.
destino_servicio() {
  local servicio="$1" nombre="$2" pedido="${3:-}" activo dir real elegido=
  if [[ -n "$pedido" ]]; then
    [[ "$pedido" == /* && "$pedido" != / ]] && real="$(realpath -m -- "$pedido")" || return 1
    case "$(realpath -ms -- "$pedido"):$real" in
      /run:*|/run/*:*|*:/run|*:/run/*|*:/)
        warn "$servicio: $pedido no sirve para una configuración permanente." >&2
        return 1 ;;
    esac
    if ! directorio_administrado "$(realpath -ms -- "$pedido")" || ! directorio_administrado "$real"; then
      warn "$servicio: no uso $pedido porque puede modificarlo alguien que no es root." >&2
      return 1
    fi
    if [[ "$servicio" == sudoers ]]; then
      ! como_root_servicio test -L "$real/$nombre" || return 1
    else
      [[ ! -L "$real/$nombre" ]] || return 1
    fi
    printf '%s/%s\n' "$real" "$nombre"
    return 0
  fi

  activo="$(archivo_visto_por_servicio "$servicio" "$nombre" || true)"
  # Conserva un archivo leído en una actualización. Evita copias que compitan
  # entre sí y respeta las máscaras del administrador, incluido /dev/null.
  if [[ -n "$activo" ]]; then
    dir="$(realpath -m -- "${activo%/*}")" || return 1
    if [[ "$servicio" == sudoers ]]; then
      como_root_servicio test -f "$activo" && ! como_root_servicio test -L "$activo" || return 1
    else
      [[ ! -L "$activo" && -f "$activo" ]] || return 1
    fi
    [[ "$activo" != /usr/lib/* && "$activo" != /run/* && "$dir" != /run/* ]] &&
      directorio_administrado "$(realpath -ms -- "${activo%/*}")" && directorio_administrado "$dir" || return 1
    printf '%s/%s\n' "$dir" "$nombre"
    return 0
  fi

  while IFS= read -r dir; do
    [[ "$dir" == /* && "$dir" != / ]] || continue
    real="$(realpath -m -- "$dir")" || continue
    case "$dir:$real" in /run/*:*|/run:*|*:/run/*|*:/run) continue ;; esac
    case "$dir" in /usr/lib/*) [[ "$servicio" == kde || "$servicio" == mime ]] || continue ;; esac
    directorio_administrado "$(realpath -ms -- "$dir")" && directorio_administrado "$real" || continue
    elegido="$real"
    break
  done < <(directorios_servicio "$servicio")
  [[ -n "$elegido" ]] || return 1
  printf '%s/%s\n' "$elegido" "$nombre"
}

servicio_ve_archivo() {
  local activo
  activo="$(archivo_visto_por_servicio "$1" "${2##*/}")" && [[ "$activo" -ef "$2" ]]
}

modulos_lee_i2c_dev() {
  local configuracion encabezado
  configuracion="$(systemd-analyze cat-config modules-load.d/i2c-dev.conf)" || return 1
  IFS= read -r encabezado <<< "$configuracion"
  [[ "$encabezado" == '# /'* && "${encabezado#\# }" -ef "$1" ]] &&
    grep -Eq '^[[:space:]]*i2c[-_]dev[[:space:]]*$' <<< "$configuracion"
}

logind_lee_powerkey() {
  local configuracion
  configuracion="$(systemd-analyze cat-config systemd/logind.conf)" || return 1
  awk '
    /^# \// { origen = substr($0, 3); seccion = "" }
    /^[[:space:]]*\[/ { seccion = $0; gsub(/[[:space:]]/, "", seccion) }
    seccion == "[Login]" && /^[[:space:]]*HandlePowerKey[[:space:]]*=/ {
      archivo = origen; valor = $0; sub(/^[^=]*=[[:space:]]*/, "", valor); sub(/[[:space:]]*$/, "", valor)
    }
    END { if (valor == "ignore") print archivo; else exit 1 }
  ' <<< "$configuracion" | {
    local archivo
    IFS= read -r archivo && [[ "$archivo" -ef "$1" ]]
  }
}

sudoers_archivos_activos() {
  local salida
  # visudo devuelve error si un archivo ajeno no está en 0440, pero sigue nombrando los
  # válidos. Con un error de sintaxis, que sí rompe la política, no nombra ninguno.
  salida="$(como_root_servicio env LC_ALL=C visudo -c)" || true
  salida="$(sed -n 's/: parsed OK$//p' <<< "$salida")"
  [[ -n "$salida" ]] && printf '%s\n' "$salida"
}

como_root_servicio() {
  if (( EUID == 0 )); then "$@"; else sudo "$@"; fi
}

sudoers_buscar_directorios() {
  local archivo activos
  activos="$(sudoers_archivos_activos)" || return 1
  while IFS= read -r archivo; do
    [[ "$archivo" == /* ]] || continue
    # Solo rutas absolutas literales. visudo confirma además la inclusión del
    # archivo que se instala, pues sudoers admite un lenguaje más amplio.
    como_root_servicio cat -- "$archivo" | sed -nE \
      -e 's@^[[:space:]]*[@#]includedir[[:space:]]+"(/[^"\\%]+)"([[:space:]]+#.*|[[:space:]]*)$@\1@p' \
      -e 's@^[[:space:]]*[@#]includedir[[:space:]]+(/[^[:space:]\\%"]+)([[:space:]]+#.*|[[:space:]]*)$@\1@p'
  done <<< "$activos"
}

sudoers_lee_regla() {
  local archivo activos identidad
  activos="$(sudoers_archivos_activos)" || return 1
  identidad="$(como_root_servicio stat -Lc '%d:%i' -- "$1")" || return 1
  while IFS= read -r archivo; do
    [[ "$(como_root_servicio stat -Lc '%d:%i' -- "$archivo" 2>/dev/null)" == "$identidad" ]] && return 0
  done <<< "$activos"
  return 1
}
