#!/usr/bin/env bash
# Ajusta el retardo de hibernación durante S3; ciclo y requisitos: docs/hyprland-modulos/energia/hibernacion.md.
# Se instala root-owned y solo acepta segundos enteros validados por el propio helper.
set -euo pipefail

DROPIN=/etc/systemd/sleep.conf.d/99-gigishell-hibernacion.conf

usage() { echo "uso: ${0##*/} {retardo <segundos>|estado}" >&2; exit 2; }

# Lee el retardo vigente del drop-in. 0 = no hay retardo puesto por GiGiShell.
leer_retardo() {
  local n
  n=$(sed -n 's/^[[:space:]]*HibernateDelaySec[[:space:]]*=[[:space:]]*\([0-9]\+\).*/\1/p' "$DROPIN" 2>/dev/null | tail -1)
  printf '%s' "${n:-0}"
}

# Usa CanHibernate de logind (swap y resume=); respuestas desconocidas se tratan como no disponible.
estado() {
  local can=""
  if command -v busctl >/dev/null 2>&1; then
    can=$(busctl --no-pager call org.freedesktop.login1 /org/freedesktop/login1 \
            org.freedesktop.login1.Manager CanHibernate 2>/dev/null \
          | sed -n 's/^s "\(.*\)"$/\1/p')
  fi
  case "$can" in
    # Los «inhibi*» son un bloqueo temporal (p. ej. el del Wake up): la máquina sí puede.
    yes|challenge|inhibited|inhibitor-blocked|challenge-inhibitor-blocked) printf 'disponible=si\nmotivo=\n' ;;
    na)  printf 'disponible=no\nmotivo=sin-swap-o-sin-resume\n' ;;
    no)  printf 'disponible=no\nmotivo=prohibido-por-politica\n' ;;
    *)   printf 'disponible=no\nmotivo=logind-no-responde\n' ;;
  esac
  printf 'retardo=%s\n' "$(leer_retardo)"
}

case "${1:-}" in
  estado)
    [[ $# -eq 1 ]] || usage
    estado
    ;;
  retardo)
    [[ $# -eq 2 ]] || usage
    # sudoers admite un argumento comodín; valida aquí el entero antes de escribir la configuración root.
    [[ "$2" =~ ^(0|[1-9][0-9]*)$ ]] \
      || { echo "el retardo debe ser un entero decimal sin ceros iniciales" >&2; exit 2; }
    ((${#2} <= 5)) || { echo "retardo fuera de rango (máximo 86400)" >&2; exit 2; }
    # Acota el retardo RTC a 24 h para evitar una suspensión que parezca no vencer nunca.
    (( $2 <= 86400 )) || { echo "retardo fuera de rango (máximo 86400)" >&2; exit 2; }
    if (( $2 == 0 )); then
      rm -f "$DROPIN"
      echo 0
      exit 0
    fi
    install -d -m 755 "$(dirname "$DROPIN")"
    tmp="$(mktemp "${DROPIN}.XXXXXX")"
    trap 'rm -f "$tmp"' EXIT
    cat > "$tmp" <<EOF
# Generado por GiGiShell (Ajustes > Pantalla > Suspensión). No lo edites a mano:
# lo reescribe /usr/local/bin/gigishell-hibernacion cada vez que se cambia el tiempo.
[Sleep]
HibernateDelaySec=$2
EOF
    chmod 644 "$tmp"
    mv -f "$tmp" "$DROPIN"
    trap - EXIT
    echo "$2"
    ;;
  *) usage ;;
esac
