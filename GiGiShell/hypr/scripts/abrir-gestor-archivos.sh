#!/usr/bin/env bash
# abrir-gestor-archivos.sh — lo que lanza SUPER+E: la carpeta personal en el
# gestor de archivos elegido (app de inode/directory en mimeapps.list).
#
# Con Dolphin NO vale `gio open ~`: si ya hay una ventana mostrando esa carpeta,
# Dolphin la enfoca en vez de abrir otra (medido, 26.08), y SUPER+E parecía
# no hacer nada la segunda vez. `--new-window` fuerza la ventana nueva. Con
# cualquier otro gestor se sigue por `gio open`, que respeta la elección del
# usuario; y si no hay ninguno resoluble, Dolphin de reserva.
default=$(xdg-mime query default inode/directory 2>/dev/null)

if [[ "$default" == org.kde.dolphin.desktop ]] && command -v dolphin >/dev/null 2>&1; then
    exec dolphin --new-window "$HOME"
fi
gio open "$HOME" 2>/dev/null || exec dolphin --new-window "$HOME"
