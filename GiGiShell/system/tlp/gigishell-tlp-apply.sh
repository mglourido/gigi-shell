#!/usr/bin/env bash
# Cambia el perfil de TLP; uso, privilegios y perfiles: docs/hyprland-modulos/energia/tlp.md.
# El helper es root-owned; sus acciones se limitan en sudoers.
set -euo pipefail

PROFILE_DIR=/etc/gigishell/tlp
TARGET=/etc/tlp.conf
ACTIVE_FILE="$PROFILE_DIR/active"
MARCA=/run/gigishell-tlp-perfil
BLOQUEO=/run/gigishell-tlp.lock

usage() { echo "uso: $0 {normal|ahorro|sav|ac|auto|status}" >&2; exit 2; }

[[ $# -eq 1 ]] || usage
mode="$1"

if [[ "$mode" == "status" ]]; then
  if [[ -r "$ACTIVE_FILE" ]]; then cat "$ACTIVE_FILE"; else echo "desconocido"; fi
  exit 0
fi

case "$mode" in
  normal|ahorro|sav|ac|auto) ;;
  *) usage ;;
esac

# Serializa cambios privilegiados y restauraciones; el lock requiere ser root-owned.
umask_previa=$(umask)
umask 077
exec 9>"$BLOQUEO"
umask "$umask_previa"
flock -x -w 10 9 || { echo "TLP está ocupado; no se pudo adquirir el bloqueo" >&2; exit 1; }

case "$mode" in
  sav|ac|auto)
    command -v tlp >/dev/null 2>&1 || { echo "tlp no está instalado" >&2; exit 1; }
    case "$mode" in
      sav)  tlp power-saver >/dev/null ;;
      ac)   tlp ac >/dev/null ;;
      auto) tlp start >/dev/null ;;
    esac
    if [[ "$mode" == "auto" ]]; then
      rm -f "$MARCA"
    else
      printf '%s\n' "$mode" > "$MARCA"
      chmod 644 "$MARCA"
    fi
    echo "$mode"
    exit 0
    ;;
esac

src="$PROFILE_DIR/$mode.conf"
[[ -r "$src" ]] || { echo "perfil no encontrado: $src (¿reinstalaste con install.sh?)" >&2; exit 1; }
command -v tlp >/dev/null 2>&1 || { echo "tlp no está instalado" >&2; exit 1; }

# Conserva el perfil anterior para poder restaurarlo si TLP rechaza el nuevo.
backup=""
backup_borrable=1
preservar_backup=0
tmp=""
active_tmp=""

limpiar_temporales() {
  [[ -z "$tmp" ]] || rm -f "$tmp" 2>/dev/null || true
  [[ -z "${active_tmp:-}" ]] || rm -f "$active_tmp" 2>/dev/null || true
  if (( backup_borrable && ! preservar_backup )) && [[ -n "$backup" ]]; then
    rm -f "$backup" 2>/dev/null || true
  fi
}

restaurar_perfil_anterior() {
  if [[ -n "$backup" ]]; then
    if mv -f "$backup" "$TARGET"; then
      backup=""
      tlp start >/dev/null || echo "aviso: tampoco se pudo reaplicar el perfil anterior" >&2
    else
      preservar_backup=1
      echo "ERROR: no se pudo restaurar $TARGET; se conserva la copia en $backup" >&2
      return 1
    fi
  else
    if rm -f "$TARGET"; then
      tlp start >/dev/null || echo "aviso: tampoco se pudo iniciar TLP sin el perfil nuevo" >&2
    else
      echo "ERROR: no se pudo retirar el perfil nuevo de $TARGET" >&2
      return 1
    fi
  fi
}
trap limpiar_temporales EXIT

if [[ -e "$TARGET" ]]; then
  backup="$(mktemp "${TARGET}.gigishell-backup.XXXXXX")"
  cp -p "$TARGET" "$backup"
  backup_borrable=0
fi

# Prepara el estado antes de reemplazar la configuración para que los fallos de
# creación/escritura del temporal no cambien /etc/tlp.conf.
active_tmp="$(mktemp "$PROFILE_DIR/active.XXXXXX")"
printf '%s\n' "$mode" > "$active_tmp"
chmod 644 "$active_tmp"

# Escritura atómica: escribe a un temporal en el mismo sistema de ficheros y renombra.
tmp="$(mktemp "${TARGET}.gigishell.XXXXXX")"
cp -f "$src" "$tmp"
chmod 644 "$tmp"
mv -f "$tmp" "$TARGET"

# Aplica el nuevo perfil sin reiniciar el servicio. `tlp start` relee /etc/tlp.conf.
rm -f "$MARCA"
if ! tlp start >/dev/null; then
  echo "tlp start falló; restauro el perfil anterior" >&2
  restaurar_perfil_anterior || true
  exit 1
fi

# Registra el modo activo para que AGS lo lea al arrancar (atómico también).
if ! mv -f "$active_tmp" "$ACTIVE_FILE"; then
  echo "No pude registrar el perfil activo; restauro el perfil anterior" >&2
  restaurar_perfil_anterior || true
  exit 1
fi
active_tmp=""
backup_borrable=1

echo "$mode"
