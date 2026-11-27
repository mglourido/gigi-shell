#!/usr/bin/env bash
# Compila gigishell-transicion-fondo y lo deja en ~/.local/bin, donde lo busca
# hypr/scripts/wallpaper.sh en cada cambio de fondo con la sesión en marcha; sin él, awww cambia
# el fondo con un fundido (ver transicion-fondo/CLAUDE.md).
#
#   transicion-fondo/instalar.sh            compilar, pasar los tests e instalar
#   transicion-fondo/instalar.sh --quitar   borrar el binario
#
# No hay nada que relanzar: wallpaper.sh lo lanza en cada cambio.
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-transicion-fondo"
cd "$(dirname "$(readlink -f "$0")")"

if [[ "${1:-}" == --quitar ]]; then
    rm -f "$DEST"
    echo "Quitado $DEST"
    exit 0
fi

export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo (sudo pacman -S rustup && rustup default stable)" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija transicion-fondo/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/transicion-fondo"
cargo test --release --quiet
cargo build --release --quiet
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-transicion-fondo" "$DEST"
echo "Instalado $DEST"
