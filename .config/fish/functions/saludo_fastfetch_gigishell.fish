function saludo_fastfetch_gigishell --description 'Limpia la pantalla y enseña fastfetch con una imagen al azar'
    set -l img (find -L $HOME/.config/fastfetch/images -regextype posix-extended -type f \
        -iregex '.*[.](png|jpe?g|webp)' 2>/dev/null | shuf -n1)
    clear
    if test -n "$img"
        command fastfetch --logo-type kitty --logo $img
    else
        command fastfetch --logo-type auto
    end
end
