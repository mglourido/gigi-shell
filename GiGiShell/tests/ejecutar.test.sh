#!/usr/bin/env bash
# El ejecutor debe filtrar bien, validar opciones y propagar fallos de tests.
source "$(dirname "$(readlink -f "$0")")/hypr/scripts/_aislado.sh"
utilidades bash dirname find grep mktemp readlink rm sed sort tail timeout

ARBOL=$T/arbol
mkdir -p "$ARBOL/tests"
cp "$RAIZ/tests/ejecutar.sh" "$ARBOL/tests/ejecutar.sh"
: > "$ARBOL/tests/binarios.txt"
cat > "$ARBOL/tests/pasa.test.sh" <<'FIN'
#!/usr/bin/env bash
exit 0
FIN
cat > "$ARBOL/tests/otro.test.sh" <<'FIN'
#!/usr/bin/env bash
exit 88
FIN
cat > "$ARBOL/tests/falla.test.sh" <<'FIN'
#!/usr/bin/env bash
exit 7
FIN

correr() {
    SALIDA=$(aislado TRABAJOS_TEST=1 PLAZO_TEST=3 "$BASH_REAL" "$ARBOL/tests/ejecutar.sh" "$@" 2>&1)
    rc=$?
}

correr --help
igual "--help sale bien" 0 "$rc"
contiene "--help documenta cómo filtrar" 'solo los que lleven ese texto en la ruta' "$SALIDA"

correr --no-existe
igual "una opción desconocida se rechaza" 2 "$rc"
contiene "indica cómo pedir ayuda" 'usa --help' "$SALIDA"

correr --solo-binarios --sin-binarios
igual "las opciones de binarios contradictorias se rechazan" 2 "$rc"

correr no-coincide
igual "un filtro vacío se detecta" 2 "$rc"
contiene "nombra el filtro sin coincidencias" 'Ningún test coincide' "$SALIDA"

SALIDA=$(aislado TRABAJOS_TEST=0 "$BASH_REAL" "$ARBOL/tests/ejecutar.sh" --sin-binarios 2>&1)
rc=$?
igual "una cantidad de trabajos inválida se rechaza" 2 "$rc"
contiene "nombra la variable inválida" 'TRABAJOS_TEST debe ser un entero positivo' "$SALIDA"

correr --sin-binarios pasa.test.sh
igual "el filtro ejecuta el test coincidente" 0 "$rc"
contiene "el coincidente pasa" '1 bien, 0 con fallos, 0 omitidos' "$SALIDA"
no_contiene "el filtro no ejecuta otro test" 'falla.test.sh|otro.test.sh' "$SALIDA"

correr --sin-binarios falla.test.sh
igual "un fallo de prueba hace fallar el ejecutor" 1 "$rc"
contiene "identifica el test que falló" 'FALLO +tests/falla.test.sh' "$SALIDA"
contiene "resume el fallo" '0 bien, 1 con fallos, 0 omitidos' "$SALIDA"

fin
