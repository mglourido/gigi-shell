#!/usr/bin/env bash
# Regresiones de la autolimpieza al inicio: bash tests/hypr/scripts/limpieza-arranque.test.sh
# El limpiador, df y notify-send son falsos; no se borra nada del sistema.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash jq cat grep mkdir rm tr tail numfmt

CONFIG=$CASA/.config/gigishell/almacenamiento.json
ESTADO=$CASA/.cache/gigishell/limpieza.json
SALIDA=$T/resultado-limpieza.json
USO=$T/uso-disco
mkdir -p "$CASA/.local/bin"
falso gigishell-almacenamiento "printf 'limpiar %s\\n' \"\$*\" >> '$REG'; cat '$SALIDA'"
cp "$BIN/gigishell-almacenamiento" "$CASA/.local/bin/gigishell-almacenamiento"
chmod +x "$CASA/.local/bin/gigishell-almacenamiento"
falso df "cat '$USO'"
anotar notify-send
copiar limpieza-arranque.sh

configurar() { printf '%s\n' "$1" > "$CONFIG"; }
ahora() { printf '%(%s)T' -1; }
guardar_estado() { mkdir -p "${ESTADO%/*}"; printf '{"ultima":%s,"ultimaAuto":%s,"ultimaManual":%s}\n' "$1" "${2:-0}" "${3:-0}" > "$ESTADO"; }
correr() { aislado "$COPIA" "$@" 2>/dev/null; }
limpiar_ejecucion() { limpiar_registro; rm -f "$ESTADO"; }

# Sin preferencia auto=true, no se invoca el limpiador aunque haya acciones marcadas.
configurar '{"acciones":{"cachePaquetes":true}}'
correr
igual "desactivada por defecto" 0 "$(grep -c '^limpiar ' "$REG" || true)"
[[ ! -e $ESTADO ]] || fallo "no escribe marca si la autolimpieza está apagada"

# El intervalo todavía vigente evita limpiar y no consume otra marca.
limpiar_ejecucion
configurar '{"auto":true,"intervaloHoras":24,"acciones":{"cachePaquetes":true}}'
marca=$(ahora); guardar_estado "$marca" 123 456
correr
igual "intervalo no vencido" 0 "$(grep -c '^limpiar ' "$REG" || true)"
igual "conserva la marca dentro del intervalo" "$marca" "$(jq -r .ultima "$ESTADO")"

# La lista blanca es la última barrera: cacheSombreadores es manual y no llega al lote.
limpiar_ejecucion
configurar '{"auto":true,"intervaloHoras":1,"acciones":{"cacheSombreadores":true}}'
correr
igual "una acción manual no se automatiza" 0 "$(grep -c '^limpiar ' "$REG" || true)"
[[ ! -e $ESTADO ]] || fallo "no consume intervalo si el lote queda vacío"

# Con el umbral configurado, disco holgado tampoco consume el intervalo.
limpiar_ejecucion
configurar '{"auto":true,"intervaloHoras":1,"umbralUso":80,"acciones":{"cachePaquetes":true}}'
guardar_estado 0
echo ' 40%' > "$USO"
correr
igual "umbral no alcanzado" 0 "$(grep -c '^limpiar ' "$REG" || true)"
igual "no adelanta la marca con disco holgado" 0 "$(jq -r .ultima "$ESTADO")"

# Con uso alto ejecuta solo acciones permitidas, y notificar=false se conserva.
limpiar_ejecucion
configurar '{"auto":true,"intervaloHoras":1,"umbralUso":80,"notificar":false,"acciones":{"cachePaquetes":true,"cacheSombreadores":true}}'
echo ' 95%' > "$USO"
echo '[{"estado":"ok","liberado":1048576,"recuperado":1048576}]' > "$SALIDA"
guardar_estado 0 7 9
correr
contiene "ejecuta la acción segura" '^limpiar limpiar cachePaquetes$' "$(grep '^limpiar ' "$REG")"
(( $(jq -r .ultimaAuto "$ESTADO") > 7 )) || fallo "actualiza la marca automática"
igual "conserva la marca manual" 9 "$(jq -r .ultimaManual "$ESTADO")"
igual "respeta notificar=false" 0 "$(grep -c '^notify-send ' "$REG" || true)"

# Una acción que pide reintento devuelve la marca automática a su valor anterior.
limpiar_ejecucion
configurar '{"auto":true,"intervaloHoras":1,"acciones":{"cachePaquetes":true}}'
echo '{"reintentar":true}' > "$SALIDA"
guardar_estado 12 10 8
correr
igual "reintentar restaura la marca anterior" 12 "$(jq -r .ultima "$ESTADO")"
igual "reintentar restaura ultimaAuto" 10 "$(jq -r .ultimaAuto "$ESTADO")"

# --ahora ignora auto, intervalo y umbral; anota la acción como manual y notifica.
limpiar_ejecucion
configurar '{"auto":false,"intervaloHoras":24,"umbralUso":99,"notificar":true,"acciones":{"cachePaquetes":true,"cacheSombreadores":true}}'
echo '[{"estado":"ok","liberado":1048576,"recuperado":524288}]' > "$SALIDA"
guardar_estado "$(ahora)" 11 13
correr --ahora
contiene "--ahora ejecuta el lote permitido" '^limpiar limpiar cachePaquetes$' "$(grep '^limpiar ' "$REG")"
igual "--ahora conserva ultimaAuto" 11 "$(jq -r .ultimaAuto "$ESTADO")"
(( $(jq -r .ultimaManual "$ESTADO") > 13 )) || fallo "--ahora actualiza ultimaManual"
contiene "--ahora notifica con la identidad estable" 'x-gigishell-event:limpieza.completada' "$(grep '^notify-send ' "$REG")"

fin
