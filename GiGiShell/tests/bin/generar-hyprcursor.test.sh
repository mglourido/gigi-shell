#!/usr/bin/env bash
# generar-hyprcursor.sh: añade la mitad hyprcursor sin degradar ni romper un tema existente.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades basename mkdir mktemp cp mv rm sed find wc cat
copiar generar-hyprcursor.sh
ICONOS=$CASA/.icons DESTINO=$CASA/datos/icons
falso xcur2png ':'
# `--extract` deja el manifest con su nombre fijo; `--create` nombra la salida a partir de él.
falso hyprcursor-util 'modo=$1 origen=$2 salida=$4
if [[ $modo == --extract ]]; then
    d=$salida/extracted_${origen##*/}; mkdir -p "$d"; echo "name = Extracted Theme" > "$d/manifest.hl"
else
    n=$(sed -n "s/^name = //p" "$origen/manifest.hl"); mkdir -p "$salida/theme_$n/hyprcursors"
    echo nuevo > "$salida/theme_$n/hyprcursors/flecha.hlc"; cp "$origen/manifest.hl" "$salida/theme_$n/"
fi'
montar() {
    rm -rf "${ICONOS:?}" "${DESTINO:?}"
    mkdir -p "$ICONOS/Prueba-Puntero/cursors"
    echo x > "$ICONOS/Prueba-Puntero/cursors/left_ptr"
    printf '[Icon Theme]\nName=Prueba\n' > "$ICONOS/Prueba-Puntero/index.theme"
}
correr() { SALIDA=$(aislado XDG_DATA_HOME="$CASA/datos" "$COPIA" "$@" 2>&1); rc=$?; }
tema=$DESTINO/Prueba-Puntero

montar; correr Prueba-Puntero
igual "genera las dos mitades" "0 nuevo x" \
    "$rc $(cat "$tema/hyprcursors/flecha.hlc") $(cat "$tema/cursors/left_ptr")"
contiene "con su nombre" '^Name=Prueba-Puntero$' "$(cat "$tema/index.theme")"
echo mio > "$tema/hyprcursors/flecha.hlc"; correr Prueba-Puntero
igual "ya generado: no se rehace" "0 mio" "$rc $(cat "$tema/hyprcursors/flecha.hlc")"

# El segundo rename falla: el tema anterior vuelve a su sitio.
falso mv "[[ \$2 == *.tmp.* ]] && exit 1; exec $(type -P mv) \"\$@\""
correr Prueba-Puntero --force
igual "fallo al publicar: conserva el anterior" "1 mio" "$rc $(cat "$tema/hyprcursors/flecha.hlc")"
igual "sin restos" "Prueba-Puntero" "$(find "$DESTINO" -mindepth 1 -maxdepth 1 -printf '%f')"
utilidades mv

montar; : > "$ICONOS/Prueba-Puntero/manifest.hl"
correr Prueba-Puntero
[[ $rc == 0 && ! -e $tema ]] || fallo "un tema que ya trae hyprcursor no se repaqueta encima"
for malo in '..' '../x' 'con espacio'; do
    correr "$malo"
    igual "nombre rechazado: $malo" 1 "$rc"
done
rm "$BIN/xcur2png"; montar; correr Prueba-Puntero
contiene "sin xcur2png dice que no es culpa del tema" 'xcur2png' "$SALIDA"
fin
