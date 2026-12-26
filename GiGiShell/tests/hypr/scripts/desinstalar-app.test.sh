#!/usr/bin/env bash
# Pruebas de desinstalar-app.sh: bash tests/hypr/scripts/desinstalar-app.test.sh
# Contrato: ante la duda no se desinstala nada. pacman, pkexec, flatpak y steam son falsos.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash jq grep head sed paste tail readlink rm
APPS=$CASA/.local/share/applications
SIS=$T/sistema          # hace de /usr: fuera de la carpeta personal
mkdir -p "$APPS" "$SIS/applications" "$CASA/.local/bin"
anotar notify-send pkexec steam
falso setsid 'exec "$@"'
falso pkcheck 'exit 2'
falso flatpak "[[ \$1 == info ]] && exit 1; echo \"flatpak \$*\" >> '$REG'"

# $T/duenos: «ruta paquete» por línea. $T/ficheros.<paquete>: lo que trae el paquete.
: > "$T/duenos"
dueno() { echo "$1 $2" >> "$T/duenos"; }
falso pacman "
case \$1 in
    -Qoq) while read -r r p; do [[ \$r == \"\$3\" ]] && { echo \"\$p\"; exit 0; }; done < '$T/duenos'; exit 1 ;;
    -Qmq) echo paquete-aur ;;
    -Qlq) [[ -f '$T/ficheros.'\$3 ]] && printf '%s\n' \"\$(< '$T/ficheros.'\$3)\" ;;
    -Rs) p=\${@: -1}
        [[ \$p == libreria ]] && { echo 'error: failed to prepare transaction' ; echo ':: removing libreria breaks dependency'; exit 1; }
        echo \"\$p\"; [[ \$p != arrastra ]] || echo systemd ;;
esac"
# instalar PAQUETE: un programa en PATH y su .desktop, los dos con dueño.
instalar() {
    falso "$1" 'exit 0'
    : > "$SIS/applications/$1.desktop"
    dueno "$BIN/$1" "$1"
    dueno "$SIS/applications/$1.desktop" "$1"
    echo "$SIS/applications/$1.desktop" > "$T/ficheros.$1"
}
for p in navegador lutris wine kitty python libreria arrastra paquete-aur; do instalar "$p"; done

detectar() { aislado "$GUIONES/desinstalar-app.sh" detectar id "$1" "$2"; }
campo() { jq -r "$1" <<< "$json"; }
comprobar() {   # $1 descripción, $2 desktop, $3 exec, $4 método, $5 objetivo
    json=$(detectar "$2" "$3")
    igual "$1: método" "$4" "$(campo .metodo)"
    [[ -z "${5:-}" ]] || igual "$1: objetivo" "$5" "$(campo .objetivo)"
}

comprobar "app de un paquete" "$SIS/applications/navegador.desktop" 'navegador %U' pacman navegador
comprobar "AUR" "$SIS/applications/paquete-aur.desktop" paquete-aur aur paquete-aur
comprobar "copia propia del .desktop con opciones" "$APPS/navegador.desktop" "$BIN/navegador --new-window %U" pacman navegador
comprobar "lanzador propio sin argumentos" "$APPS/mio.desktop" 'kitty %F' pacman kitty

# Un acceso directo que USA un programa para abrir otra cosa: quitarlo se llevaría el programa.
for caso in 'navegador --profile-directory=Default --app-id=abc' \
            'env LUTRIS_SKIP_INIT=1 lutris lutris:rungameid/3' \
            'env WINEPREFIX="/x/.wine" wine C:\\juego.lnk' \
            'kitty -e htop' \
            'sh -c "python /x/cosa.py"'; do
    comprobar "«$caso»" "$APPS/acceso.desktop" "$caso" desconocido
    contiene "«$caso»: con motivo" . "$(campo .error)"
done
comprobar "favorito sin .desktop y con argumentos" '' 'navegador --app=https://ejemplo.invalid' desconocido
limpiar_registro
salida=$(aislado "$GUIONES/desinstalar-app.sh" desinstalar id "$APPS/acceso.desktop" 'kitty -e htop' Htop)
igual "desinstalar un acceso directo ajeno" error "$salida"
no_contiene "no llama a pkexec" '^pkexec' "$(registro)"

# Flatpak: una web instalada como app comparte identificador con el navegador entero.
comprobar flatpak '' 'flatpak run --branch=stable org.ejemplo.App @@u %U @@' flatpak org.ejemplo.App
comprobar "web de un navegador flatpak" '' '/usr/bin/flatpak run org.ejemplo.Nav --app-id=abc' desconocido
comprobar "web flatpak con la URL entre comillas" '' 'flatpak run org.ejemplo.Nav "--app=https://ejemplo.invalid/?a=1"' desconocido
comprobar steam '' 'steam steam://rungameid/440' steam 440

# Algo depende del paquete: se explica y no se toca.
comprobar "con dependientes" "$SIS/applications/libreria.desktop" libreria pacman libreria
contiene "el motivo de pacman" 'breaks dependency' "$(campo .error)"
limpiar_registro
salida=$(aislado "$GUIONES/desinstalar-app.sh" desinstalar id "$SIS/applications/libreria.desktop" libreria Lib)
igual "con dependientes: error" error "$salida"
no_contiene "con dependientes: sin pkexec" '^pkexec' "$(registro)"
json=$(detectar "$SIS/applications/arrastra.desktop" arrastra)
contiene "avisa si se lleva algo del sistema" systemd "$(campo .aviso)"

# ── pacman de verdad (falso) ────────────────────────────────────────────────
desinstalar() { limpiar_registro; aislado "$GUIONES/desinstalar-app.sh" desinstalar id "$SIS/applications/navegador.desktop" navegador Nav; }
igual "ok" ok "$(desinstalar)"
contiene "solo ese paquete" '^pkexec /usr/bin/pacman -Rns --noconfirm -- navegador$' "$(registro)"
falso pkexec 'exit 126'
igual "diálogo cerrado" cancelado "$(desinstalar)"
igual "cancelar no avisa" "" "$(eventos)"

# ── Borrado manual ───────────────────────────────────────────────────────────
anotar pkexec
printf '#!/bin/sh\n' > "$CASA/.local/bin/suelta"; chmod +x "$CASA/.local/bin/suelta"
: > "$APPS/suelta.desktop"; : > "$CASA/.local/bin/vecina"
comprobar manual "$APPS/suelta.desktop" "$CASA/.local/bin/suelta" manual
igual "lista solo el binario y el .desktop" "$CASA/.local/bin/suelta $APPS/suelta.desktop" "$(campo '.ficheros | join(" ")')"
igual "sin contraseña de por medio, confirma Orion" true "$(campo .confirmar)"

# Un symlink cuyo destino es de un paquete: se quita el enlace, nunca el fichero del paquete.
: > "$SIS/de-paquete"; chmod +x "$SIS/de-paquete"; dueno "$SIS/de-paquete" base
ln -s "$SIS/de-paquete" "$CASA/.local/bin/alias"
comprobar "alias a un paquete" "$APPS/alias.desktop" "$CASA/.local/bin/alias" manual
igual "el destino con dueño no se lista" "$CASA/.local/bin/alias" "$(campo '.ficheros | join(" ")')"

# «cd» es del intérprete, no un fichero: nunca puede acabar en un rm (menos aún como root).
: > "$APPS/guion.desktop"
comprobar "orden interna del shell" "$APPS/guion.desktop" "bash -c 'cd /x && ./run'" manual
igual "solo el .desktop" "$APPS/guion.desktop" "$(campo '.ficheros | join(" ")')"
limpiar_registro
igual "borrado" ok "$(aislado "$GUIONES/desinstalar-app.sh" desinstalar id "$APPS/suelta.desktop" "$CASA/.local/bin/suelta" Suelta)"
[[ ! -e $CASA/.local/bin/suelta && ! -e $APPS/suelta.desktop ]] || fallo "borra lo listado"
[[ -e $CASA/.local/bin/vecina ]] || fallo "y nada más"
no_contiene "dentro de la carpeta personal, sin root" '^pkexec' "$(registro)"
fin
