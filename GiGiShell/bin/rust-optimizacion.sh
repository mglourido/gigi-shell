# shellcheck shell=bash
# Fuente común de los `<crate>/instalar.sh`: si este equipo eligió binarios optimizados
# (pregunta de install.sh), compila los binarios Rust para la CPU EXACTA donde se compilan.
#
# No es un script ejecutable: se carga con `source` justo antes de `cargo test`/`cargo build`.
#
# La elección vive en ~/.config/gigishell/compilacion-rust.conf, que solo escribe install.sh:
#   nativo=1        compilar con -C target-cpu=native
#   cpu=<modelo>    la CPU para la que se eligió (la compara bin/preflight.sh)
#   tests=0         no pasar `cargo test` antes de instalar (sin la línea, se pasan)
# Se lee del fichero y no de una variable que pase install.sh porque los mensajes de
# reintento y preflight mandan a recompilar con `bash <crate>/instalar.sh` a mano: sin el
# fichero, ese reintento volvería en silencio a un binario genérico.
# GIGISHELL_RUST_NATIVO=0|1 en el entorno pisa el fichero para una compilación suelta.
#
# Qué se aplica y qué no (porqué completo en docs/rust-migracion.md, «Binarios optimizados»):
#   - `-C target-cpu=native`: el planificador y TODAS las extensiones de esta CPU (AVX2,
#     AVX-512, BMI2, FMA…). Es un superconjunto de x86-64-v3/v4: pedir además un nivel
#     solo podría quitar extensiones, nunca añadirlas.
#   - El opt-level NO cambia: cada Cargo.toml ya elige velocidad (3) donde hay ruta caliente
#     y tamaño ("s") en los daemons que pasan el día dormidos, donde importa la RAM.
#   - Ni PGO ni BOLT: necesitan una carga de trabajo representativa y llvm-profdata, y
#     estos binarios no tienen una ruta caliente que lo amortice.
# Con target-cpu=native el binario puede morir con SIGILL en otra CPU: es justo el
# compromiso que se acepta al elegir «sí» (cada usuario compila en su equipo).

gigishell_rust_conf="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/compilacion-rust.conf"
gigishell_rust_nativo="${GIGISHELL_RUST_NATIVO:-}"
if [[ -z "$gigishell_rust_nativo" && -r "$gigishell_rust_conf" ]]; then
    gigishell_rust_nativo="$(sed -n 's/^nativo=//p' "$gigishell_rust_conf" | tail -n1)"
fi
if [[ "$gigishell_rust_nativo" == 1 ]]; then
    # Se añade a lo que ya hubiera en RUSTFLAGS en vez de pisarlo. Cargo guarda las flags
    # en la huella de cada compilación: cambiar de elección recompila todo solo.
    export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C target-cpu=native"
    echo "Compilando para la CPU de este equipo (target-cpu=native)."
fi

# Los tests del crate, salvo que install.sh eligiera saltarlos. GIGISHELL_RUST_TESTS=0|1 lo pisa.
gigishell_rust_tests="${GIGISHELL_RUST_TESTS:-}"
if [[ -z "$gigishell_rust_tests" ]] && grep -qsx 'tests=0' "$gigishell_rust_conf"; then
    gigishell_rust_tests=0
fi
if [[ "$gigishell_rust_tests" == 0 ]]; then
    probar_crate() { echo "Tests omitidos (elección de install.sh; GIGISHELL_RUST_TESTS=1 los pasa)."; }
else
    probar_crate() { cargo test --release --quiet; }
fi
unset gigishell_rust_conf gigishell_rust_nativo gigishell_rust_tests
