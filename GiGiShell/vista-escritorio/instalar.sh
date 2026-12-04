#!/usr/bin/env bash
# Compila gigishell-vista-escritorio y lo deja en ~/.local/bin, que es donde lo busca
# ags/modulos/barra/escritorios/vistaEnVivo.ts cada vez que se abre una miniatura (y el menú de
# SUPER+Tab, ags/modulos/vista-escritorios/capturaEscritorios.ts).
#
#   vista-escritorio/instalar.sh   compilar, pasar los tests e instalar
#
# No hay nada que relanzar: la barra lo arranca bajo demanda y ve el binario en la siguiente
# miniatura.
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-vista-escritorio"
cd "$(dirname "$(readlink -f "$0")")"

export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo: instala Rust con curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija vista-escritorio/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/vista-escritorio"
# Binarios para la CPU de este equipo si install.sh lo eligió (ver el propio fichero).
source ../bin/rust-optimizacion.sh
cargo test --release --quiet
cargo build --release --quiet
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-vista-escritorio" "$DEST"
echo "Instalado $DEST"
