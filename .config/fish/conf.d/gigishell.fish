# Configuración COMPARTIDA de Fish (versionada en dotfiles).
#
# Fish carga conf.d/*.fish ANTES que config.fish, que queda LOCAL de cada equipo
# y sin versionar: ahí escriben los instaladores (rustup deja además su propio
# conf.d/rustup.fish, también local). Nada de rutas de una máquina aquí.
# Ver GiGiShell/bin/shell-local.sh.

if test -r /usr/share/cachyos-fish-config/cachyos-config.fish
    source /usr/share/cachyos-fish-config/cachyos-config.fish
end

# Saludo al abrir la terminal (sustituye al de CachyOS). La imagen solo en las
# terminales que la saben pintar; en el resto, fastfetch con el logo ASCII.
function fish_greeting
    command -q fastfetch; or return
    set -l terminal $TERM_PROGRAM
    test -n "$terminal"; or set terminal $TERM
    switch "$terminal"
        case kitty xterm-kitty ghostty xterm-ghostty WezTerm konsole
            saludo_fastfetch_gigishell
        case '*'
            fastfetch
    end
end

# Repo bare de GiGiShell (install.sh). No se llama `dotfiles` para no pisar el del usuario.
# Solo si se instaló lo de desarrollo: para usar el shell no hace falta.
if test -f "$HOME/GiGiShell/tests/ejecutar.sh"
    alias gigishell='git --git-dir=$HOME/.local/share/gigishell/repo.git --work-tree=$HOME'
end

# Fish 4 no siempre vuelve a ejecutar esta función después de que el perfil de
# CachyOS instala sus bindings; aplicarla aquí hace efectivos Alt+1..Alt+9.
if status is-interactive
    fish_user_key_bindings
end
