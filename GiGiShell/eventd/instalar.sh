#!/usr/bin/env bash
# Compila gigishell-eventd y lo deja en ~/.local/bin, desde donde lo lanza el autostart
# de Hyprland (hypr/gigishell/autostart.lua).
#
#   eventd/instalar.sh   compilar, pasar los tests e instalar
#
# Tras instalar hay que relanzar el monitor para que lo note. Basta con volver a
# ejecutarlo: la instancia nueva retira a la que corriera (cerrojo en $XDG_RUNTIME_DIR).
#   setsid -f ~/.local/bin/gigishell-eventd
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-eventd"
cd "$(dirname "$(readlink -f "$0")")"

# rustup deja cargo en ~/.cargo/bin, que no siempre está en el PATH de un script.
export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo: instala Rust con curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija eventd/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/eventd"
# Binarios para la CPU de este equipo si install.sh lo eligió (ver el propio fichero).
source ../bin/rust-optimizacion.sh
cargo test --release --quiet
cargo build --release --quiet
# `install` escribe a un temporal y renombra: sustituye el binario aunque esté corriendo.
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-eventd" "$DEST"
echo "Instalado $DEST"
