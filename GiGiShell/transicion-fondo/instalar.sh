#!/usr/bin/env bash
# Compila gigishell-transicion-fondo y lo deja en ~/.local/bin, donde lo busca
# hypr/scripts/wallpaper.sh en cada cambio de fondo (ver transicion-fondo/CLAUDE.md).
#
#   transicion-fondo/instalar.sh   compilar, pasar los tests e instalar
#
# No hay nada que relanzar: wallpaper.sh lo lanza en cada cambio.
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-transicion-fondo"
cd "$(dirname "$(readlink -f "$0")")"

export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo: instala Rust con curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija transicion-fondo/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/transicion-fondo"
# Binarios para la CPU de este equipo si install.sh lo eligió (ver el propio fichero).
source ../bin/rust-optimizacion.sh
cargo test --release --quiet
cargo build --release --quiet
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-transicion-fondo" "$DEST"
echo "Instalado $DEST"
