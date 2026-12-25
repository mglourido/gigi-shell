#!/usr/bin/env bash
# Pruebas de abrir-gestor-archivos.sh: bash tests/hypr/scripts/abrir-gestor-archivos.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash
anotar gio dolphin
falso xdg-mime "printf '%s\n' \"\$(< '$T/mime')\""
abrir() { echo "$1" > "$T/mime"; limpiar_registro; aislado "$GUIONES/abrir-gestor-archivos.sh"; registro; }

igual "dolphin: ventana nueva" "dolphin --new-window $CASA" "$(abrir org.kde.dolphin.desktop)"
igual "otro gestor: se respeta" "gio open $CASA" "$(abrir org.gnome.Nautilus.desktop)"
falso gio 'exit 1'
igual "sin gestor resoluble: dolphin" "dolphin --new-window $CASA" "$(abrir '')"
fin
