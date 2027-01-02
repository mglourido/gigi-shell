#!/usr/bin/env bash
# Genera hyprcursor para un tema XCursor; diseño y límites: docs/hyprland-modulos/puntero/README.md.
# Uso: --list | --ruta <tema> | <tema> [destino] [--force]
set -euo pipefail

DESTINO_BASE="${XDG_DATA_HOME:-$HOME/.local/share}/icons"
RUTAS_ICONOS=("$DESTINO_BASE" "$HOME/.icons" /usr/local/share/icons /usr/share/icons)

msg() { printf '%s\n' "$*" >&2; }
die() { msg "error: $*"; exit 1; }

validar_nombre_tema() {
  [[ "$1" != . && "$1" != .. && "$1" =~ ^[A-Za-z0-9._+-]+$ ]] \
    || die "nombre de tema inválido: $1"
}

# Respeta el orden de precedencia de XCursor y libhyprcursor.
buscar_tema() {
  local nombre="$1" ruta
  for ruta in "${RUTAS_ICONOS[@]}"; do
    [ -d "$ruta/$nombre" ] && { printf '%s\n' "$ruta/$nombre"; return 0; }
  done
  return 1
}

listar() {
  local ruta dir nombre vistos=()
  # Deja el estado en la última columna: printf alinea por bytes, no por ancho visual.
  printf '%-34s %-42s %s\n' TEMA RUTA ESTADO
  for ruta in "${RUTAS_ICONOS[@]}"; do
    [ -d "$ruta" ] || continue
    for dir in "$ruta"/*/; do
      nombre="$(basename "$dir")"
      # Excluye temas de iconos de app, que no contienen cursors/.
      [ -d "$dir/cursors" ] || continue
      [[ " ${vistos[*]-} " == *" $nombre "* ]] && continue
      vistos+=("$nombre")
      printf '%-34s %-42s %s\n' "$nombre" "$dir" \
        "$([ -f "$dir/manifest.hl" ] && echo hyprcursor || echo 'solo XCursor')"
    done
  done
}

[ "${1:-}" = "--list" ] && { listar; exit 0; }

# install.sh usa --ruta para compartir este orden de búsqueda.
if [ "${1:-}" = "--ruta" ]; then
  [ -n "${2:-}" ] || die "--ruta necesita un tema"
  validar_nombre_tema "$2"
  buscar_tema "$2" || exit 1
  exit 0
fi

FUERZA=0
args=()
for a in "$@"; do
  case "$a" in
    --force) FUERZA=1 ;;
    -*) die "opción desconocida: $a" ;;
    *) args+=("$a") ;;
  esac
done
set -- "${args[@]-}"

ORIGEN_NOMBRE="${1:-}"
[ -n "$ORIGEN_NOMBRE" ] || die "falta el tema. Prueba: $0 --list"
DESTINO_NOMBRE="${2:-$ORIGEN_NOMBRE}"
validar_nombre_tema "$ORIGEN_NOMBRE"

# El nombre también llega a HYPRCURSOR_THEME y `hyprctl setcursor`; limita a un token seguro.
validar_nombre_tema "$DESTINO_NOMBRE"

command -v hyprcursor-util >/dev/null || die "falta hyprcursor-util (paquete hyprcursor)"

# `hyprcursor-util --extract` necesita xcur2png, que el paquete hyprcursor no instala.
command -v xcur2png >/dev/null \
  || die "falta xcur2png, que es lo que usa 'hyprcursor-util --extract' para leer los XCursor (Arch/CachyOS: sudo pacman -S --needed xcur2png). No es problema del tema: sin él no se puede generar ninguno."

ORIGEN="$(buscar_tema "$ORIGEN_NOMBRE")" || die "no encuentro el tema '$ORIGEN_NOMBRE'. Prueba: $0 --list"
[ -d "$ORIGEN/cursors" ] || die "'$ORIGEN' no tiene cursors/: no es un tema XCursor"

DESTINO="$DESTINO_BASE/$DESTINO_NOMBRE"
if [ -f "$DESTINO/manifest.hl" ] && [ "$FUERZA" -eq 0 ]; then
  msg "'$DESTINO_NOMBRE' ya tiene soporte hyprcursor ($DESTINO). Nada que hacer (--force para rehacer)."
  exit 0
fi

# No repaquetes un tema con manifest en el origen: la copia de usuario taparía la versión SVG del sistema.
if [ -f "$ORIGEN/manifest.hl" ] && [ "$FUERZA" -eq 0 ]; then
  msg "'$ORIGEN_NOMBRE' ya trae soporte hyprcursor de fábrica ($ORIGEN). Nada que hacer."
  exit 0
fi

TMP="$(mktemp -d)"
STAGING=
RESPALDO=
COMMIT=0
limpiar_temporales() {
  local resultado=$?
  if (( resultado != 0 )) && [[ -n "$RESPALDO" && -d "$RESPALDO" ]]; then
    # Si falla el segundo rename, retira cualquier salida parcial y restaura el
    # tema anterior. El respaldo vive junto al destino, en el mismo filesystem.
    if [[ -e "$DESTINO" || -L "$DESTINO" ]]; then rm -rf -- "$DESTINO"; fi
    if mv -- "$RESPALDO" "$DESTINO"; then
      RESPALDO=
    else
      msg "No pude restaurar el tema anterior desde $RESPALDO"
    fi
  fi
  if (( COMMIT == 1 )) && [[ -n "$RESPALDO" && -d "$RESPALDO" ]]; then
    rm -rf -- "$RESPALDO" || msg "No pude retirar el respaldo $RESPALDO"
  fi
  [[ -z "$STAGING" ]] || rm -rf -- "$STAGING"
  rm -rf -- "$TMP"
}
trap limpiar_temporales EXIT

msg "Extrayendo $ORIGEN …"
hyprcursor-util --extract "$ORIGEN" -o "$TMP" >/dev/null

EXTRAIDO="$TMP/extracted_$(basename "$ORIGEN")"
[ -d "$EXTRAIDO" ] || die "hyprcursor-util no dejó nada en $EXTRAIDO"

# --create deriva el nombre del directorio del manifest; alinéalo con el destino.
sed -i "s/^name = .*/name = $DESTINO_NOMBRE/" "$EXTRAIDO/manifest.hl"

msg "Creando tema hyprcursor …"
hyprcursor-util --create "$EXTRAIDO" -o "$TMP" >/dev/null
CREADO="$TMP/theme_$DESTINO_NOMBRE"
[ -d "$CREADO/hyprcursors" ] || die "hyprcursor-util no generó $CREADO/hyprcursors"

mkdir -p "$DESTINO_BASE"
if [[ -L "$DESTINO" ]]; then
  die "el destino '$DESTINO' es un symlink; no reemplazo rutas enlazadas"
fi
if [[ -e "$DESTINO" && ! -d "$DESTINO" ]]; then
  die "el destino '$DESTINO' existe y no es un directorio"
fi

# Prepara la salida en el mismo filesystem para sustituirla mediante rename.
STAGING="$(mktemp -d "$DESTINO_BASE/.${DESTINO_NOMBRE}.tmp.XXXXXX")"
if [[ -d "$DESTINO" ]]; then cp -a "$DESTINO/." "$STAGING/"; fi
rm -rf -- "$STAGING/hyprcursors"
cp -r "$CREADO/hyprcursors" "$STAGING/hyprcursors"
cp "$CREADO/manifest.hl" "$STAGING/manifest.hl"

# Si origen y destino coinciden, conserva cursors/ y añade solo hyprcursors/.
if [ "$ORIGEN" != "$DESTINO" ]; then
  rm -rf -- "$STAGING/cursors"
  cp -r "$ORIGEN/cursors" "$STAGING/cursors"
  # index.theme es lo que hace que XCursor reconozca el directorio como tema.
  if [ -f "$ORIGEN/index.theme" ]; then
    sed "s/^Name=.*/Name=$DESTINO_NOMBRE/" "$ORIGEN/index.theme" > "$STAGING/index.theme"
  else
    printf '[Icon Theme]\nName=%s\n' "$DESTINO_NOMBRE" > "$STAGING/index.theme"
  fi
fi

if [[ -e "$DESTINO" ]]; then
  RESPALDO="$DESTINO_BASE/.${DESTINO_NOMBRE}.previous.$$.$RANDOM"
  while [[ -e "$RESPALDO" || -L "$RESPALDO" ]]; do
    RESPALDO="$DESTINO_BASE/.${DESTINO_NOMBRE}.previous.$$.$RANDOM"
  done
  mv -- "$DESTINO" "$RESPALDO"
fi
mv -- "$STAGING" "$DESTINO"
STAGING=
COMMIT=1

msg "Listo: $DESTINO ($(find "$DESTINO/hyprcursors" -name '*.hlc' | wc -l) formas)"
msg "Elígelo en Ajustes > Dispositivos > Puntero > Tema del puntero."
