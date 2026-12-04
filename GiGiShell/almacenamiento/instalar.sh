#!/usr/bin/env bash
# Compila gigishell-almacenamiento y lo deja en ~/.local/bin, desde donde lo llaman Ajustes >
# Almacenamiento (ags/servicios/disco/) y hypr/scripts/limpieza-arranque.sh.
#
#   almacenamiento/instalar.sh   compilar, pasar los tests e instalar
#
# No hay nada que relanzar: se ejecuta bajo demanda y la siguiente llamada ya usa el nuevo.
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-almacenamiento"
cd "$(dirname "$(readlink -f "$0")")"

export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo: instala Rust con curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija almacenamiento/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/almacenamiento"
# Binarios para la CPU de este equipo si install.sh lo eligió (ver el propio fichero).
source ../bin/rust-optimizacion.sh
cargo test --release --quiet
cargo build --release --quiet
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-almacenamiento" "$DEST"
echo "Instalado $DEST"
