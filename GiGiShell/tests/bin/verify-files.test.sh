#!/usr/bin/env bash
# verify-files.sh (pre-push): qué detiene el push y qué no se repite.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades dirname file sha256sum realpath mkdir mktemp mv tail rm cat chmod grep
copiar verify-files.sh
ARBOL=$T/repo/GiGiShell
mkdir -p "$ARBOL"
cd "$ARBOL" || exit 1
# `git diff --quiet` falla mientras exista la marca: es «hay cambios sin commitear».
falso git "case \$1 in rev-parse) echo '$T/repo' ;; diff) [[ ! -e '$T/sucio' ]] ;; esac"
correr() { limpiar_registro; SALIDA=$(aislado GIGISHELL="$ARBOL" "$COPIA" "$@" 2>&1); rc=$?; }

for fuera in ags/x.test.ts hypr/x.spec.js hypr/test_x.py hypr/x.test.sh hypr/x.test.lua; do
    correr "GiGiShell/$fuera"
    igual "test fuera de tests/: $fuera" 1 "$rc"
    correr "GiGiShell/tests/$fuera"
    igual "dentro de tests/ sí: $fuera" 0 "$rc"
done

cp "$(type -P true)" inocente.txt
correr inocente.txt
igual "ejecutable disfrazado de texto" 1 "$rc"
echo hola > nota.txt

# Optimizar cambia el archivo: el push se detiene una vez y no se repite el trabajo.
mkdir -p Wallpapers/sub; echo imagen > Wallpapers/sub/a.png
falso oxipng "echo oxipng \"\$@\" >> '$REG'; echo opt >> \"\${!#}\"; : > '$T/sucio'"
correr nota.txt
igual "PNG optimizado: hay que commitear" 1 "$rc"
contiene "optimiza en subcarpetas" 'sub/a\.png' "$(registro)"
rm -f "$T/sucio"
correr nota.txt
igual "tras el commit pasa" 0 "$rc"
no_contiene "sin volver a optimizar" 'oxipng' "$(registro)"
echo otra > Wallpapers/b.png; rm "$BIN/oxipng"
correr nota.txt
igual "imagen nueva sin oxipng: se detiene y lo dice" 1 "$rc"
contiene "dice qué instalar" 'pacman -S --needed oxipng' "$SALIDA"
rm -r Wallpapers

antivirus() {   # versión, código de salida del análisis
    falso clamscan "[[ \$1 == --version ]] && { echo '$1'; exit 0; }; echo analiza >> '$REG'; exit $2"
}
antivirus v1 1; correr nota.txt
igual "hallazgo: detiene" 1 "$rc"
antivirus v1 0; correr nota.txt
igual "limpio tras un hallazgo: se vuelve a analizar" "0 1" "$rc $(grep -c analiza "$REG")"
correr nota.txt
igual "sin cambios: no se analiza" "0 0" "$rc $(grep -c analiza "$REG")"
antivirus v2 0; correr nota.txt
igual "firmas nuevas: se analiza" 1 "$(grep -c analiza "$REG")"
antivirus v3 2; correr nota.txt
igual "motor roto: no bloquea el push" 0 "$rc"
antivirus v3 0; correr nota.txt
igual "y no quedó como revisado" 1 "$(grep -c analiza "$REG")"
fin
