#!/usr/bin/env bash
# shell-local.sh: crea los locales de las shells sin pisar nunca uno del usuario sin respaldo.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades date mkdir mktemp chmod mv ln rm cat grep awk dirname readlink find sort xargs
copiar shell-local.sh
COPIAS=$T/copias
montar() {
    rm -rf "${CASA:?}" "${COPIAS:?}"
    mkdir -p "$CASA/.config/fish/conf.d"; : > "$CASA/.config/fish/conf.d/gigishell.fish"
}
correr() { SALIDA=$(aislado LINK_BACKUP="$COPIAS" "$COPIA" "$@" 2>&1); rc=$?; }
foto() { find "$CASA" -printf '%p %y %s\n' | sort; }

montar
antes=$(foto); correr --check
igual "--check: falla y no escribe" "1 $antes" "$rc $(foto)"
correr
igual "equipo limpio" 0 "$rc"
contiene "el local de bash carga el compartido" '\. "\$HOME/\.config/bash/bashrc"' "$(cat "$CASA/.bashrc")"
igual "~/.zshrc apunta al local, que es el que lee zsh" "$CASA/.config/zsh/.zshrc" "$(readlink "$CASA/.zshrc")"
antes=$(foto); correr --check
igual "idempotente y --check en verde" "0 $antes" "$rc $(foto)"

# Ficheros ajenos: sin --force ni se tocan; con él van al respaldo.
montar
echo 'alias mio=1' > "$CASA/.bashrc"
echo 'export BUN=1' > "$CASA/.zshrc"
correr
igual "avisa y falla" 1 "$rc"
igual "intactos" "alias mio=1 export BUN=1" "$(cat "$CASA/.bashrc" "$CASA/.zshrc" | xargs)"
correr --force
igual "--force" 0 "$rc"
igual "respaldados" "alias mio=1 export BUN=1" "$(cat "$COPIAS/.bashrc" "$COPIAS/.zshrc" | xargs)"
[[ -L "$CASA/.zshrc" ]] || fallo "~/.zshrc queda enlazado"

# Qué cuenta como «ya carga el compartido»: una orden activa, no una mención.
caso() {   # esperado contenido
    montar; printf '%s\n' "$2" > "$CASA/.bashrc"; correr
    local r=no; grep -q '^OK .*\.bashrc$' <<< "$SALIDA" && r=si
    igual "«$2»" "$1" "$r"
    igual "«$2»: intacto" "$2" "$(cat "$CASA/.bashrc")"
}
caso si 'source ~/.config/bash/bashrc'
caso si '[[ -r ~/.config/bash/bashrc ]] && . ~/.config/bash/bashrc'
caso no '# source ~/.config/bash/bashrc'
caso no 'echo ~/.config/bash/bashrc'
fin
