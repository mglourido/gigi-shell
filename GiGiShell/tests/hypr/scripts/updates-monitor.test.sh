#!/usr/bin/env bash
# Pruebas de updates-monitor.sh (arranque, --revisar y ramas que no toca updates-monitor.test.py):
#   bash tests/hypr/scripts/updates-monitor.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash jq awk tr dirname mktemp mv rm mkdir nice cat grep date timeout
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

# --revisar conserva su contrato JSON y usa paru si yay no está instalado.
printf 'ID=arch\n' > "$T/os-release"
mkdir -p "$T/pci"
copiar updates-monitor.sh /etc/os-release "$T/os-release" '/sys/bus/pci/devices/*' "$T/pci/*"
echo '{}' > "$PREFS"
falso checkupdates "printf '%s\\n' 'linux 1 -> 2'"
cat > "$BIN/paru" <<EOF
#!$BASH_REAL
printf '%s\\n' "\$*" >> '$T/paru-llamadas'
printf '%s\\n' 'app-git r1 -> r2 [1d]'
EOF
chmod +x "$BIN/paru"
revision=$(aislado "$COPIA" --revisar)
igual "--revisar usa paru como ayudante" paru "$(jq -r '.ayudante' <<< "$revision")"
igual "--revisar conserva sistema y AUR en JSON" '["linux","app-git"]' \
    "$(jq -c '[.sistema.paquetes[0].name,.aur.paquetes[0].name]' <<< "$revision")"
igual "paru recibe la consulta sin color" '-Qua --color never' "$(< "$T/paru-llamadas")"
igual "la barra queda actualizada con la misma consulta" linux "$(jq -r '.kernel[0].name' "$OUT")"

# Si hay yay y paru, se respeta el orden de preferencia que publica la revisión.
cat > "$BIN/yay" <<EOF
#!$BASH_REAL
printf '%s\\n' "\$*" >> '$T/yay-llamadas'
printf '%s\\n' 'otra-app 3 -> 4 [2d]'
EOF
chmod +x "$BIN/yay"
revision=$(aislado "$COPIA" --revisar)
igual "yay tiene preferencia si están los dos ayudantes" yay "$(jq -r '.ayudante' <<< "$revision")"
igual "no se consulta paru cuando se elige yay" 1 "$(awk 'END {print NR+0}' "$T/paru-llamadas")"
igual "se consulta yay una vez" 1 "$(awk 'END {print NR+0}' "$T/yay-llamadas")"
fin
