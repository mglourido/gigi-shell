#!/usr/bin/env bash
# bloquear.sh: pase lo que pase con el fondo, la sesión se bloquea; y nunca dos hyprlock.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat dirname readlink
anotar hyprlock
copiar bloquear.sh
ayudante() { printf '#!%s\necho "%s $*" >> %q\nexit %s\n' "$BASH_REAL" "$1" "$REG" "$2" > "$T/guion/$1"; chmod +x "$T/guion/$1"; }
correr() { limpiar_registro; aislado "$COPIA" "$@" >/dev/null 2>&1; registro; }

falso pidof 'exit 1'
ayudante fondo-bloqueo.py 0; ayudante tiempo-bloqueo.py 1
igual "bloquea tras sortear el fondo" $'fondo-bloqueo.py iniciar\ntiempo-bloqueo.py disponible\nhyprlock ' "$(correr)"
contiene "pasa los argumentos a hyprlock" '^hyprlock --grace 0$' "$(correr --grace 0)"

ayudante tiempo-bloqueo.py 0
: > "$CASA/.config/hypr/hyprlock-tiempo.conf"
contiene "con ubicación, la config con el tiempo" '^hyprlock --config .*/hypr/hyprlock-tiempo\.conf$' "$(correr)"

mkdir -p "$T/config de Hyprland"
: > "$T/config de Hyprland/hyprlock-tiempo.conf"
limpiar_registro
aislado GIGISHELL_HYPR_DIR="$T/config de Hyprland" "$COPIA"
igual "con ubicación, usa la variante del directorio activo" \
    "hyprlock --config $T/config de Hyprland/hyprlock-tiempo.conf" "$(registro | tail -n1)"
igual "con -c explícito conserva sus argumentos" "hyprlock -c $T/una ruta.conf" \
    "$(correr -c "$T/una ruta.conf" | tail -n1)"

ayudante fondo-bloqueo.py 1; rm -f "${T:?}/guion/tiempo-bloqueo.py"
contiene "selector roto y sin ayudante del tiempo: bloquea igual" '^hyprlock ' "$(correr)"
rm -f "${T:?}/guion/fondo-bloqueo.py"
contiene "sin ningún ayudante: bloquea igual" '^hyprlock ' "$(correr)"

falso pidof '[[ $1 == hyprlock ]]'
igual "ya bloqueado: no lanza un segundo hyprlock" "" "$(correr)"
fin
