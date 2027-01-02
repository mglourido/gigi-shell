#!/usr/bin/env bash
# Pruebas de bin/rust-al-dia.sh en un árbol y un HOME temporales: no toca los binarios reales.
set -u
RAIZ=$(cd "$(dirname "$0")/../.." && pwd -P)
T=$(mktemp -d) || exit 1
trap 'rm -rf "${T:?}"' EXIT
FALLOS=0
ARBOL=$T/arbol
BINARIO=$T/casa/.local/bin/gigishell-brillo
CONF=$T/casa/.config/gigishell/compilacion-rust.conf
RESPALDO=$T/casa/.local/bin/gigishell-notif-respaldo
SERVICIO=$T/casa/.local/share/dbus-1/services/org.freedesktop.Notifications.service
GUARDIAN_BIN=$T/sistema/usr/local/bin/gigishell-guardian
GUARDIAN_CATEGORIAS=$T/sistema/usr/local/share/gigishell-guardian/categorias.json
GUARDIAN_UNIDAD=$T/sistema/etc/systemd/system/gigishell-guardian.service

preparar() {
  rm -rf "$ARBOL" "$T/casa"
  mkdir -p "$ARBOL/bin" \
    "$ARBOL"/{brillo,notif-respaldo,guardian}/{src,.cargo} \
    "$ARBOL/system/guardian" \
    "$(dirname "$BINARIO")" "$(dirname "$CONF")" "$(dirname "$SERVICIO")" \
    "$(dirname "$GUARDIAN_BIN")" "$(dirname "$GUARDIAN_CATEGORIAS")" "$(dirname "$GUARDIAN_UNIDAD")"
  cp "$RAIZ/bin/rust-al-dia.sh" "$RAIZ/bin/rust-optimizacion.sh" "$ARBOL/bin/"
  sed -i "s|/usr/local/bin/gigishell-guardian|$GUARDIAN_BIN|g; s|/usr/local/share/gigishell-guardian/categorias.json|$GUARDIAN_CATEGORIAS|g; s|/etc/systemd/system/gigishell-guardian.service|$GUARDIAN_UNIDAD|g" \
    "$ARBOL/bin/rust-al-dia.sh"
  cp "$RAIZ/guardian/categorias.json" "$ARBOL/guardian/"
  cp "$RAIZ/system/guardian/gigishell-guardian.service" "$ARBOL/system/guardian/gigishell-guardian.service"
  touch "$ARBOL"/{brillo,notif-respaldo,guardian}/{instalar.sh,Cargo.toml,Cargo.lock,CLAUDE.md,src/main.rs,.cargo/config.toml} \
    "$CONF"
  find "$ARBOL" "$T/casa" "$T/sistema" -exec touch -d '2020-01-01' {} +
  echo x > "$BINARIO"; echo x > "$RESPALDO"
  echo x > "$GUARDIAN_BIN"
  printf '[D-BUS Service]\nName=org.freedesktop.Notifications\nExec=%s\n' "$RESPALDO" > "$SERVICIO"
  cp "$ARBOL/guardian/categorias.json" "$GUARDIAN_CATEGORIAS"
  sed "s/__UID__/$(id -u)/" "$ARBOL/system/guardian/gigishell-guardian.service" > "$GUARDIAN_UNIDAD"
  touch -d '2021-01-01' "$BINARIO" "$RESPALDO"
  touch -d '2021-01-01' "$GUARDIAN_BIN"
}
espera() {   # al-dia|pendiente crate descripción
  local real=pendiente
  env -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$T/casa" bash "$ARBOL/bin/rust-al-dia.sh" "$2" 2>/dev/null && real=al-dia
  [[ "$real" == "$1" ]] || { echo "FALLO: $3 (esperaba $1, salió $real)"; FALLOS=$((FALLOS + 1)); }
}

preparar; espera al-dia brillo "binario posterior a su código"
preparar; touch "$ARBOL/brillo/src/main.rs"; espera pendiente brillo "código más nuevo"
preparar; touch "$ARBOL/brillo/Cargo.toml"; espera pendiente brillo "cambió el manifiesto"
preparar; touch "$ARBOL/brillo/Cargo.lock"; espera pendiente brillo "cambió una dependencia bloqueada"
preparar; touch "$ARBOL/brillo/.cargo/config.toml"; espera pendiente brillo "cambió la configuración del crate"
preparar; touch "$ARBOL/brillo/instalar.sh"; espera pendiente brillo "cambió el instalador del crate"
preparar; touch "$ARBOL/notif-respaldo/src/main.rs"; espera al-dia brillo "cambió otro crate"
preparar; touch "$ARBOL/brillo/CLAUDE.md"; espera al-dia brillo "solo cambió la documentación"
preparar; touch "$ARBOL/bin/rust-optimizacion.sh"; espera pendiente brillo "cambiaron las opciones de compilación"
preparar; touch "$CONF"; espera pendiente brillo "cambió la elección de CPU nativa"
preparar; rm "$CONF"; espera al-dia brillo "sin elección guardada"
preparar; rm "$BINARIO"; espera pendiente brillo "falta el binario"
preparar; : > "$BINARIO"; espera pendiente brillo "binario vacío"
preparar; espera al-dia notif-respaldo "binario y servicio D-Bus coinciden"
preparar; rm "$SERVICIO"; espera pendiente notif-respaldo "falta su servicio D-Bus"
preparar
printf '[D-BUS Service]\nName=org.freedesktop.Notifications\nExec=/usr/bin/notif-respaldo\n' > "$SERVICIO"
espera pendiente notif-respaldo "servicio D-Bus apunta a otro binario"
preparar; espera al-dia guardian "binario, categorías y unidad coinciden"
preparar; printf roto > "$GUARDIAN_CATEGORIAS"; espera pendiente guardian "categorías distintas del repo"
preparar; printf roto > "$GUARDIAN_UNIDAD"; espera pendiente guardian "unidad con UID o configuración desfasados"
preparar; espera pendiente no-existe "crate desconocido"

(( FALLOS == 0 )) && echo "Todo bien"
exit "$(( FALLOS > 0 ))"
