# shellcheck shell=bash

# Recupera archivos de la ruta anterior sin moverlos ni sobrescribir el destino.
copiar_datos_anteriores() {
  local modo="$1" origen="$2" destino="$3" marca="$3/$4" nombre encontrados=0 pendientes=0
  shift 4
  [[ "$origen" != "$destino" && ! "$origen" -ef "$destino" && ! -e "$marca" && ! -L "$marca" ]] || return 0
  for nombre in "$@"; do
    [[ -f "$origen/$nombre" && ! -L "$origen/$nombre" ]] || continue
    encontrados=1
    [[ ! -e "$destino/$nombre" && ! -L "$destino/$nombre" ]] || continue
    if [[ "$modo" == check ]]; then
      echo "PENDIENTE copiar $origen/$nombre -> $destino/$nombre"
      pendientes=1
    else
      if ! mkdir -p -- "$destino" || ! cp -pT --no-clobber -- "$origen/$nombre" "$destino/$nombre"; then
        echo "ERROR no pude copiar $origen/$nombre a $destino" >&2
        return 1
      fi
      echo "COPY  $destino/$nombre <- $origen/$nombre"
    fi
  done
  # Si el usuario borra un dato ya migrado, la copia antigua no debe reaparecer.
  if (( encontrados )) && [[ "$modo" != check ]]; then
    ( set -o noclobber; : > "$marca" ) || return 1
  fi
  return "$pendientes"
}

migrar_datos_xdg() {
  local modo="$1" config="$2" datos="$3" anterior="$HOME/.config/gigishell" fallos=0

  copiar_datos_anteriores "$modo" "$anterior" "$config/gigishell" .migracion-xdg \
    preferences.json apps-predeterminadas.json apps-inicio.json calendario.json reloj.json \
    puntosDulces.json google-calendar-creds.json google-calendar-sync.json antivirus.json \
    security.json virustotal-creds.json || fallos=1

  # La marca adicional permite completar instalaciones antiguas sin volver a
  # importar credenciales ni restaurar estados efímeros de la sesión.
  copiar_datos_anteriores "$modo" "$anterior" "$config/gigishell" .migracion-xdg-ajustes \
    display.json devices.json system_state.json datetime.json audioPresets.json \
    almacenamiento.json camara.json inactividad.json hibernacion.json \
    wallpapers.json acento.json gestos.json tray-apps.json wakeup-opciones.json \
    notif-rules.json notif-sistema.json gpu-perfil compilacion-rust.conf ananicy-ags || fallos=1

  copiar_datos_anteriores "$modo" "$HOME/.config/power-save" "$config/power-save" \
    .migracion-xdg config.json || fallos=1
  copiar_datos_anteriores "$modo" "$HOME/.local/share/gigishell" "$datos/gigishell" \
    .migracion-xdg face.png || fallos=1
  copiar_datos_anteriores "$modo" "$HOME/.local/share/orion" "$datos/orion" \
    .migracion-xdg favorites.json historial.json || fallos=1
  return "$fallos"
}
