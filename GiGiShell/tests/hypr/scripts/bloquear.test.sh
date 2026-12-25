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
contiene "con ubicación, la config con el tiempo" '^hyprlock --config .*/hypr/hyprlock-tiempo\.conf$' "$(correr)"

ayudante fondo-bloqueo.py 1; rm -f "${T:?}/guion/tiempo-bloqueo.py"
contiene "selector roto y sin ayudante del tiempo: bloquea igual" '^hyprlock ' "$(correr)"
rm -f "${T:?}/guion/fondo-bloqueo.py"
contiene "sin ningún ayudante: bloquea igual" '^hyprlock ' "$(correr)"

falso pidof '[[ $1 == hyprlock ]]'
igual "ya bloqueado: no lanza un segundo hyprlock" "" "$(correr)"
fin
