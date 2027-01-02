# shellcheck shell=bash
# Fuente compartida por los instaladores Rust antes de `cargo test`/`cargo build`; política completa: bin/CLAUDE.md.
# Lee `compilacion-rust.conf` (nativo, CPU y tests); GIGISHELL_RUST_NATIVO y GIGISHELL_RUST_TESTS permiten anularlo.
# Un binario `target-cpu=native` puede fallar con SIGILL en otra CPU.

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
