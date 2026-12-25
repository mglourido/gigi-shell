#!/usr/bin/env bash
# rust-optimizacion.sh: las elecciones de install.sh llegan a `cargo`.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
utilidades sed tail grep
anotar cargo
CONF=$CASA/.config/gigishell/compilacion-rust.conf
# resultado [VAR=valor]… → "RUSTFLAGS|cargo llamado"
resultado() {
    limpiar_registro
    local flags
    flags=$(aislado "$@" "$BASH_REAL" -c "set -euo pipefail; source '$RAIZ/bin/rust-optimizacion.sh' >/dev/null
        probar_crate >/dev/null; printf %s \"\${RUSTFLAGS:-}\"")
    printf '%s|%s' "$flags" "$(registro)"
}
PRUEBA='cargo test --release --quiet'
igual "sin elección: genérico y con tests" "|$PRUEBA" "$(resultado)"
printf '# c\nnativo=1\ncpu=x\n' > "$CONF"
igual "nativo" "-C target-cpu=native|$PRUEBA" "$(resultado)"
igual "no pisa RUSTFLAGS" "-C x -C target-cpu=native|$PRUEBA" "$(resultado RUSTFLAGS='-C x')"
igual "la variable manda sobre el fichero" "|$PRUEBA" "$(resultado GIGISHELL_RUST_NATIVO=0)"
printf 'nativo=0\ntests=0\n' > "$CONF"
igual "tests=0: no se pasan" "|" "$(resultado)"
igual "se pueden forzar" "|$PRUEBA" "$(resultado GIGISHELL_RUST_TESTS=1)"
fin
