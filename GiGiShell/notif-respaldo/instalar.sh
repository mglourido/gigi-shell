#!/usr/bin/env bash
# Compila gigishell-notif-respaldo, lo deja en ~/.local/bin y registra su activación D-Bus.
#
#   notif-respaldo/instalar.sh   compilar, pasar los tests e instalar
#
# No hay nada que relanzar: el bus lo arranca solo cuando llega una notificación y AGS no tiene
# org.freedesktop.Notifications. Con AGS vivo no corre nunca.
#
# El .service se GENERA (no es un symlink al repo) porque `Exec=` exige una ruta absoluta y no
# expande `~` ni variables. Vive en ~/.local/share/dbus-1/services, que el bus mira ANTES que
# /usr/share: si hay un dunst o un mako instalado, su autoactivación queda tapada por esta.
set -euo pipefail

DEST="$HOME/.local/bin/gigishell-notif-respaldo"
SERVICIO="${XDG_DATA_HOME:-$HOME/.local/share}/dbus-1/services/org.freedesktop.Notifications.service"
cd "$(dirname "$(readlink -f "$0")")"

# Que el bus relea los .service ya, sin esperar a la próxima sesión. Si falla (sin sesión gráfica,
# desde un TTY), lo hará al volver a entrar.
recargar_bus() {
    busctl --user call org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus ReloadConfig \
        >/dev/null 2>&1 || echo "Aviso: no se pudo recargar el bus; surtirá efecto en la próxima sesión" >&2
}

export PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null || { echo "Falta cargo: instala Rust con curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2; exit 1; }

# Fuera del repo; la misma ruta que fija notif-respaldo/.cargo/config.toml.
export CARGO_TARGET_DIR="$HOME/.cache/gigishell/cargo/notif-respaldo"
# Binarios para la CPU de este equipo si install.sh lo eligió (ver el propio fichero).
source ../bin/rust-optimizacion.sh
cargo test --release --quiet
cargo build --release --quiet
install -Dm755 "$CARGO_TARGET_DIR/release/gigishell-notif-respaldo" "$DEST"

mkdir -p "$(dirname "$SERVICIO")"
printf '[D-BUS Service]\nName=org.freedesktop.Notifications\nExec=%s\n' "$DEST" > "$SERVICIO"
recargar_bus
echo "Instalado $DEST y su activación en $SERVICIO"
