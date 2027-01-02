#!/usr/bin/env bash
# ejecutar.sh: opciones, filtro, fallos y las dos ejecuciones en paralelo (AGS y jaulas).
source "$(dirname "$0")/hypr/scripts/_aislado.sh"
utilidades bash dirname env find mktemp rm sed sleep sort tail timeout touch

# node y python3 falsos: ejecutan cada «test» con bash, así no hacen falta aquí.
falso node '[[ $1 == -p ]] && { echo true; exit; }
exec bash "$2"'
falso python3 'shift; exec bash "$@"'

ARBOL=$T/arbol
mkdir -p "$ARBOL/tests/ags" "$ARBOL/tests/contratos"
cp "$RAIZ/tests/ejecutar.sh" "$ARBOL/tests/ejecutar.sh"
: > "$ARBOL/tests/binarios.txt"
echo 'exit 0' > "$ARBOL/tests/pasa.test.sh"
echo 'exit 7' > "$ARBOL/tests/falla.test.sh"
# `a` solo pasa si `b` corre a la vez; `b` falla con `a` todavía en marcha; `c` no termina.
echo 'for i in {1..100}; do [[ -e marca ]] && break; sleep 0.02; done; sleep 0.3; [[ -e marca ]]' > "$ARBOL/tests/ags/a.test.ts"
echo 'touch marca; sleep 0.1; exit 7' > "$ARBOL/tests/ags/b.test.ts"
echo 'sleep 10' > "$ARBOL/tests/ags/c.test.ts"
echo 'exit 0' > "$ARBOL/tests/contratos/barra-real.test.py"
# Resúmenes reales de unittest y node --test: todo saltado (una prueba, una clase entera, node) y en parte.
mkdir -p "$ARBOL/tests/saltos"
printf 'printf "%%s\\n" s "Ran 1 test in 0.000s" "OK (skipped=1)"\n' > "$ARBOL/tests/saltos/una.test.py"
printf 'printf "%%s\\n" "Ran 0 tests in 0.000s" "OK (skipped=1)"\n' > "$ARBOL/tests/saltos/clase.test.py"
printf 'printf "%%s\\n" "Ran 0 tests in 0.000s" "OK"\n' > "$ARBOL/tests/saltos/cero.test.py"
printf 'printf "%%s\\n" s. "Ran 1 test in 0.000s" "OK (skipped=1)"\n' > "$ARBOL/tests/saltos/clase-y-una.test.py"
printf 'printf "%%s\\n" "SALTADO: falta bwrap, Hyprland"\n' > "$ARBOL/tests/saltos/jaula.test.py"
printf 'printf "%%s\\n" "ℹ tests 2" "ℹ skipped 2"\n' > "$ARBOL/tests/saltos/node.test.ts"
printf 'printf "%%s\\n" "ℹ tests 2" "ℹ skipped 1"\n' > "$ARBOL/tests/saltos/Parte.test.ts"

correr() {
    SALIDA=$(aislado TRABAJOS_TEST="${TRABAJOS:-1}" PLAZO_TEST="${PLAZO:-10}" \
        "$BASH_REAL" "$ARBOL/tests/ejecutar.sh" "$@" 2>&1)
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

TRABAJOS=0 correr --sin-binarios
igual "una cantidad de trabajos inválida se rechaza" 2 "$rc"
contiene "nombra la variable inválida" 'TRABAJOS_TEST debe ser un entero positivo' "$SALIDA"

correr --sin-binarios pasa.test.sh
igual "el filtro ejecuta el test coincidente" 0 "$rc"
contiene "el coincidente pasa" '1 bien, 0 con fallos, 0 omitidos' "$SALIDA"
no_contiene "el filtro no ejecuta otro test" 'falla\.test\.sh' "$SALIDA"

correr --sin-binarios falla.test.sh
igual "un fallo de prueba hace fallar el ejecutor" 1 "$rc"
contiene "identifica el test que falló" 'FALLO +tests/falla\.test\.sh' "$SALIDA"
contiene "resume el fallo" '0 bien, 1 con fallos, 0 omitidos' "$SALIDA"

correr --sin-binarios SALTOS/
igual "saltarse pruebas no es un fallo" 0 "$rc"
veces "lo que se salta entero sale como omitido" 5 'OMITIDO +tests/saltos/(una\.test\.py|clase\.test\.py|cero\.test\.py|jaula\.test\.py|node\.test\.ts)' "$SALIDA"
contiene "cero pruebas no es un éxito" 'OMITIDO +tests/saltos/cero\.test\.py \(unittest no ejecutó ninguna prueba\)' "$SALIDA"
contiene "la jaula omitida explica sus dependencias" 'OMITIDO +tests/saltos/jaula\.test\.py \(falta bwrap, Hyprland\)' "$SALIDA"
veces "lo que se salta en parte sale bien y lo dice" 2 'OK +tests/saltos/(clase-y-una\.test\.py|Parte\.test\.ts) .*saltadas: 1' "$SALIDA"
contiene "el recuento separa los omitidos, sin mirar mayúsculas en el filtro" '2 bien, 0 con fallos, 5 omitidos' "$SALIDA"

TRABAJOS=2 PLAZO=2 correr --sin-binarios tests/ags/
igual "un fallo en paralelo hace fallar el ejecutor" 1 "$rc"
contiene "dos tests de AGS corren a la vez" 'OK +tests/ags/a\.test\.ts' "$SALIDA"
contiene "cada fallo se atribuye a su test" 'FALLO +tests/ags/b\.test\.ts' "$SALIDA"
contiene "el que no termina se corta" 'No ha terminado en 2 s' "$SALIDA"
contiene "cuenta todos los resultados" '1 bien, 2 con fallos, 0 omitidos' "$SALIDA"

TRABAJOS=4 correr --sin-binarios --jaulas-en-paralelo contratos/
igual "las jaulas en paralelo salen bien" 0 "$rc"
veces "barra reparte sus casos en dos jaulas" 2 'OK +tests/contratos/barra-real\.test\.py \(grupo [12]\)' "$SALIDA"

correr --sin-binarios --sin-jaulas contratos/
contiene "--sin-jaulas las omite" 'OMITIDO +tests/contratos/barra-real\.test\.py' "$SALIDA"

# Sin Cargo, cada crate debe quedar visible como omitido; con Cargo se conserva su resultado.
mkdir -p "$ARBOL/crate-ejemplo"
printf '%s\n' crate-ejemplo > "$ARBOL/tests/binarios.txt"
correr --solo-binarios
igual "sin cargo no falla el ejecutor" 0 "$rc"
contiene "sin cargo se informa el crate omitido" 'OMITIDO +crate-ejemplo \(Rust\) \(falta cargo\)' "$SALIDA"
contiene "sin cargo no se cuenta como éxito" '0 bien, 0 con fallos, 1 omitidos' "$SALIDA"

falso cargo '[[ "$*" == "test --quiet --locked" ]]'
correr --solo-binarios
igual "cargo recibe las opciones previstas" 0 "$rc"
contiene "cargo correcto cuenta como éxito" '1 bien, 0 con fallos, 0 omitidos' "$SALIDA"

falso cargo 'exit 7'
correr --solo-binarios
igual "un fallo de cargo sigue siendo fallo" 1 "$rc"
contiene "el fallo se atribuye al crate" 'FALLO +crate-ejemplo \(Rust\)' "$SALIDA"

fin
