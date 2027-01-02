#!/usr/bin/env bash
# Actualiza o borra firmas de ClamAV con privilegios root; contexto: docs/hyprland-modulos/seguridad/clamav.md.
# Se instala root-owned y sudoers limita las acciones a `update` y `purge`.
set -uo pipefail

UNIT=clamav-freshclam.service
DB_DIR=/var/lib/clamav

unit_exists() {
  local state
  state=$(systemctl show --property=LoadState "$UNIT" 2>/dev/null) || return 1
  [[ -n "$state" && "$state" != LoadState=not-found ]]
}

db_date() {
  local newest="" f
  for f in "$DB_DIR"/daily.cld "$DB_DIR"/daily.cvd "$DB_DIR"/main.cvd; do
    [[ -f "$f" ]] || continue
    [[ -z "$newest" || "$f" -nt "$newest" ]] && newest="$f"
  done
  if [[ -n "$newest" ]]; then date -r "$newest" '+%Y-%m-%d %H:%M'; else echo desconocida; fi
}

case "${1:-}" in
  # AGS llama a update al iniciar sesión; el helper restaura el estado previo de la unidad.
  update) ;;
  purge)
    [[ -d "$DB_DIR" && ! -L "$DB_DIR" ]] || { echo "no existe $DB_DIR" >&2; exit 1; }
    # Borra solo ficheros regulares de primer nivel; no sigas enlaces ni elimines temporales de subdirectorios.
    find "$DB_DIR" -mindepth 1 -maxdepth 1 -type f -delete \
      || { echo "no pude borrar la base de firmas de $DB_DIR" >&2; exit 1; }
    echo "base de firmas borrada"; exit 0 ;;
  *) echo "uso interno: $0 {update|purge}" >&2; exit 2 ;;
esac

command -v freshclam >/dev/null 2>&1 || { echo "freshclam no está instalado" >&2; exit 1; }

# freshclam no puede compartir su log con la unidad activa; se ejecuta en primer plano y se restaura la unidad.
restaurar_pendiente=false
actualizacion_completada=false
restaurar_servicio() {
  $restaurar_pendiente || return 0
  # Dos intentos acotados cubren errores transitorios, tanto en el flujo normal como al salir por señal.
  if systemctl start "$UNIT" >/dev/null 2>&1 \
    || systemctl start "$UNIT" >/dev/null 2>&1; then
    restaurar_pendiente=false
    return 0
  fi
  echo "no pude restaurar $UNIT" >&2
  return 1
}

al_salir() {
  local rc=$?
  trap - EXIT
  trap '' HUP INT TERM
  if ! $actualizacion_completada && $restaurar_pendiente; then
    restaurar_servicio || rc=1
  fi
  exit "$rc"
}

# Restaura la unidad al salir por señal o error; SIGKILL y un apagado brusco no se pueden atrapar.
trap al_salir EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if unit_exists && systemctl is-active --quiet "$UNIT"; then
  restaurar_pendiente=true
  systemctl stop "$UNIT" >/dev/null 2>&1 || {
    echo "no pude detener $UNIT; no se ejecutó freshclam" >&2
    exit 1
  }
fi

rc=0
freshclam --stdout || rc=$?

# Restaura el estado previo; una unidad inexistente no invalida la actualización manual.
service_rc=0
restaurar_servicio || service_rc=1
actualizacion_completada=true

if (( rc == 0 )); then
  if (( service_rc == 0 )); then
    echo "firmas actualizadas ($(db_date))"
  else
    echo "firmas actualizadas, pero no se pudo dejar $UNIT en el estado solicitado" >&2
    rc=1
  fi
else
  echo "freshclam falló (código $rc)" >&2
  (( service_rc == 0 )) || rc=1
fi
exit "$rc"
