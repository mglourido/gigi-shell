#!/usr/bin/env bash
# Pruebas de bin/rust-al-dia.sh en un árbol y un HOME temporales: no toca los binarios reales.
set -u
RAIZ=$(readlink -f "$(dirname "$0")/../..")
T=$(mktemp -d) || exit 1
trap 'rm -rf "${T:?}"' EXIT
FALLOS=0
ARBOL=$T/arbol
BINARIO=$T/casa/.local/bin/gigishell-brillo
CONF=$T/casa/.config/gigishell/compilacion-rust.conf
RESPALDO=$T/casa/.local/bin/gigishell-notif-respaldo

preparar() {
  rm -rf "$ARBOL" "$T/casa"
  mkdir -p "$ARBOL/bin" "$ARBOL"/{brillo,notif-respaldo}/src "$(dirname "$BINARIO")" "$(dirname "$CONF")"
  cp "$RAIZ/bin/rust-al-dia.sh" "$RAIZ/bin/rust-optimizacion.sh" "$ARBOL/bin/"
  touch "$ARBOL"/{brillo,notif-respaldo}/{instalar.sh,Cargo.toml,CLAUDE.md,src/main.rs} "$CONF"
  find "$ARBOL" "$T/casa" -exec touch -d '2020-01-01' {} +
  echo x > "$BINARIO"; echo x > "$RESPALDO"
  touch -d '2021-01-01' "$BINARIO" "$RESPALDO"
}
espera() {   # al-dia|pendiente crate descripción
  local real=pendiente
  env -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$T/casa" bash "$ARBOL/bin/rust-al-dia.sh" "$2" 2>/dev/null && real=al-dia
  [[ "$real" == "$1" ]] || { echo "FALLO: $3 (esperaba $1, salió $real)"; FALLOS=$((FALLOS + 1)); }
}

preparar; espera al-dia brillo "binario posterior a su código"
preparar; touch "$ARBOL/brillo/src/main.rs"; espera pendiente brillo "código más nuevo"
preparar; touch "$ARBOL/notif-respaldo/src/main.rs"; espera al-dia brillo "cambió otro crate"
preparar; touch "$ARBOL/brillo/CLAUDE.md"; espera al-dia brillo "solo cambió la documentación"
preparar; touch "$ARBOL/bin/rust-optimizacion.sh"; espera pendiente brillo "cambiaron las opciones de compilación"
preparar; touch "$CONF"; espera pendiente brillo "cambió la elección de CPU nativa"
preparar; rm "$CONF"; espera al-dia brillo "sin elección guardada"
preparar; rm "$BINARIO"; espera pendiente brillo "falta el binario"
preparar; : > "$BINARIO"; espera pendiente brillo "binario vacío"
preparar; espera pendiente notif-respaldo "falta su servicio D-Bus"
preparar; espera pendiente no-existe "crate desconocido"

(( FALLOS == 0 )) && echo "Todo bien"
exit "$(( FALLOS > 0 ))"
