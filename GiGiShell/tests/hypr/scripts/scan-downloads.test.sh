#!/usr/bin/env bash
# Pruebas de scan-downloads.sh: bash tests/hypr/scripts/scan-downloads.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash
anotar notify-send
falso xdg-user-dir "printf '%s\n' \"\$(< '$T/xdg')\""
printf '#!%s\necho "scan $1" >> %q\n' "$BASH_REAL" "$REG" > "$CASA/.config/hypr/scripts/scan-file.sh"
chmod +x "$CASA/.config/hypr/scripts/scan-file.sh"
correr() { echo "$1" > "$T/xdg"; limpiar_registro; aislado "$GUIONES/scan-downloads.sh"; }

# Sin carpeta configurada, xdg-user-dir responde con la personal: nunca se escanea el HOME entero.
correr "$CASA"
igual "sin carpeta de descargas" analisis.sin-carpeta "$(eventos)"
no_contiene "no escanea" '^scan' "$(registro)"
mkdir "$CASA/Descargas"
correr "$CASA"; igual "respaldo en ~/Descargas" "scan $CASA/Descargas" "$(registro)"
mkdir "$CASA/Mis bajadas"
correr "$CASA/Mis bajadas"; igual "la configurada, con espacios" "scan $CASA/Mis bajadas" "$(registro)"
fin
