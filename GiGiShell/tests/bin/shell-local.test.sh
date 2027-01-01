#!/usr/bin/env bash
# shell-local.sh: crea los locales de las shells sin pisar nunca uno del usuario sin respaldo.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades date mkdir mktemp chmod mv ln rm cp cat grep awk dirname readlink find sort xargs
copiar shell-local.sh
cp "$GUIONES/config-xdg.sh" "$(dirname "$COPIA")/config-xdg.sh"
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

# Los archivos compartidos siguen en el checkout, los locales van donde los lee la shell.
montar
config="$T/config personal"
zdot="$T/zsh personal"
mkdir -p "$CASA/.config/zsh/functions" "$CASA/.config/fish/functions" "$zdot"
printf 'export GIGI_PRUEBA=cargado\n' > "$CASA/.config/zsh/gigishell.zshenv"
touch "$CASA/.config/zsh/gigishell.zshrc" "$CASA/.config/zsh/functions/compartida.zsh"
touch "$CASA/.config/fish/functions/compartida.fish"
printf 'personal\n' > "$zdot/gigishell.zshrc"
SALIDA=$(aislado XDG_CONFIG_HOME="$config" ZDOTDIR="$zdot" "$COPIA" 2>&1); rc=$?
igual "crea los locales en el XDG y ZDOTDIR activos" 0 "$rc"
[[ -f "$zdot/.zshenv" && -f "$zdot/.zshrc" && -f "$config/fish/config.fish" ]] \
    || fallo "faltan locales en la ruta activa"
igual "redirige al local de Zsh" "$zdot/.zshrc" "$(readlink "$CASA/.zshrc")"
igual "respeta un compartido personalizado" personal "$(cat "$zdot/gigishell.zshrc")"
igual "enlaza las funciones de Zsh y los compartidos de Fish" \
    "$CASA/.config/zsh/functions/compartida.zsh $CASA/.config/fish/conf.d/gigishell.fish $CASA/.config/fish/functions/compartida.fish" \
    "$(readlink -f "$zdot/functions/compartida.zsh") $(readlink -f "$config/fish/conf.d/gigishell.fish") $(readlink -f "$config/fish/functions/compartida.fish")"
SALIDA=$(aislado XDG_CONFIG_HOME="$config" ZDOTDIR="$zdot" "$COPIA" --check 2>&1); rc=$?
igual "el chequeo reconoce las rutas activas" 0 "$rc"
if zsh=$(command -v zsh); then
    igual "Zsh carga el entorno compartido desde ZDOTDIR" cargado \
        "$(aislado XDG_CONFIG_HOME="$config" ZDOTDIR="$zdot" "$zsh" -fc 'source "$HOME/.zshenv"; print -r -- "$GIGI_PRUEBA"')"
fi

montar
config="$T/config sin ZDOTDIR"
mkdir -p "$CASA/.config/zsh"
printf 'source "$ZDOTDIR/gigishell.zshrc"\nalias conservar=1\n' > "$CASA/.config/zsh/.zshrc"
printf '# preferencia local de Fish\n' > "$CASA/.config/fish/config.fish"
SALIDA=$(aislado XDG_CONFIG_HOME="$config" "$COPIA" --force 2>&1); rc=$?
igual "usa la carpeta XDG de Zsh cuando ZDOTDIR no está definido" 0 "$rc"
igual "redirige al local de Zsh en XDG" "$config/zsh/.zshrc" "$(readlink "$CASA/.zshrc")"
igual "conserva los ajustes locales de las dos shells" \
    "source \"\$ZDOTDIR/gigishell.zshrc\" alias conservar=1 # preferencia local de Fish" \
    "$(cat "$config/zsh/.zshrc" "$config/fish/config.fish" | tr '\n' ' ' | sed 's/ $//')"
fin
