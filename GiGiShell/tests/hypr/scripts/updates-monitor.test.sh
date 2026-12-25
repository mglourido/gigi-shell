#!/usr/bin/env bash
# Pruebas de updates-monitor.sh (arranque y ramas que no toca updates-monitor.test.py):
#   bash tests/hypr/scripts/updates-monitor.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash jq awk tr dirname mktemp mv rm mkdir nice cat grep date
falso ionice 'shift; exec "$@"'
PREFS=$CASA/.config/gigishell/preferences.json
OUT=$CASA/.config/gigishell/updates.json
falso apt "printf '%s\n' 'Listing...' \
'linux-image-generic/jammy-updates 6.2 amd64 [upgradable from: 6.1]' \
'libdrm-amdgpu1/jammy 2.5 amd64 [upgradable from: 2.4]' \
'vim/jammy,now 9.1 amd64 [upgradable from: 9.0]' \
'curl/jammy 8.1 amd64 [upgradable from: 8.0]'"
printf 'ID=ubuntu\nID_LIKE=debian\n' > "$T/os-release"
mkdir -p "$T/pci/0000:01"; echo 0x030000 > "$T/pci/0000:01/class"; echo 0x1002 > "$T/pci/0000:01/vendor"
copiar updates-monitor.sh /etc/os-release "$T/os-release" '/sys/bus/pci/devices/*' "$T/pci/*"
campo() { jq -c "$1" "$OUT"; }
correr() { echo "$1" > "$PREFS"; TOPE=10 aislado "$COPIA" 2>/dev/null; }

correr '{"updatesPeriodic":false,"updatesWatchList":["curl","no-pendiente"]}'
igual "sin periódicas ni inotify: termina solo" 0 $?
igual "kernel aparte" '["linux-image-generic"]' "$(campo '[.kernel[].name]')"
igual "driver de la GPU presente" '[{"name":"libdrm-amdgpu1","from":"2.4","to":"2.5"}]' "$(campo .gpu)"
igual "vigilado" '["curl"]' "$(campo '[.watched[].name]')"
igual "el resto, contado" '[1,["vim"]]' "$(campo '[.system,.systemSample]')"

correr '{"updatesMonitor":false}'
[[ ! -e $OUT ]] || fallo "desactivado: retira el aviso anterior"
fin
