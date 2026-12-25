#!/usr/bin/env bash
# temp-monitor.sh: qué sensor elige, histéresis y no despertar una GPU dormida.
# /sys es un árbol falso y cada espera entre vueltas aplica el siguiente paso.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat jq rm grep
anotar notify-send
S=$T/sys
copiar temp-monitor.sh '/sys/class/hwmon/hwmon*' "$S/hwmon/hwmon*" '/sys/bus/pci/devices/*' "$S/pci/*"
espera_por_pasos

mkdir -p "$S/hwmon/hwmon0" "$S/pci/0000:01:00.0/hwmon/hwmon1" "$S/pci/0000:01:00.0/power" \
         "$S/pci/0000:02:00.0/power" "$S/pci/0000:03:00.0"
echo coretemp > "$S/hwmon/hwmon0/name"
echo 'Core 0' > "$S/hwmon/hwmon0/temp2_label";   echo 99000 > "$S/hwmon/hwmon0/temp2_input"
echo 'Package id 0' > "$S/hwmon/hwmon0/temp1_label"
# amdgpu: temp1 = edge; temp2 = junction, más alta por diseño.
echo 0x030000 > "$S/pci/0000:01:00.0/class"; echo 0x1002 > "$S/pci/0000:01:00.0/vendor"
echo 60000 > "$S/pci/0000:01:00.0/hwmon/hwmon1/temp1_input"
echo 95000 > "$S/pci/0000:01:00.0/hwmon/hwmon1/temp2_input"
echo active > "$S/pci/0000:01:00.0/power/runtime_status"
# NVIDIA (sin hwmon) y un dispositivo que no es gráfica.
echo 0x030200 > "$S/pci/0000:02:00.0/class"; echo 0x10de > "$S/pci/0000:02:00.0/vendor"
echo suspended > "$S/pci/0000:02:00.0/power/runtime_status"
echo 0x020000 > "$S/pci/0000:03:00.0/class"; echo 0x10de > "$S/pci/0000:03:00.0/vendor"
falso nvidia-smi "echo \"nvidia-smi \$*\" >> '$REG'; cat '$T/nvidia'"

cpu() { echo "echo ${1}000 > '$S/hwmon/hwmon0/temp1_input'"; }
correr() {   # <temperatura inicial> [guion de cada vuelta siguiente…]
    limpiar_registro
    echo "${1}000" > "$S/hwmon/hwmon0/temp1_input"; shift
    pasos "$@"
    aislado "$BASH_REAL" "$COPIA" >/dev/null 2>"$T/err"; registro
}

salida=$(correr 85 "$(cpu 90)" "$(cpu 82)" "$(cpu 79)" "$(cpu 84)" "$(cpu 86)")
igual "histéresis: avisa a 85, no repite y se rearma por debajo de 80" \
    "temperatura.cpu-alta temperatura.cpu-normal temperatura.cpu-alta" "$(eventos)"
contiene "lee el paquete de la CPU, no un núcleo" 'CPU sobrecalentada: 85°C' "$salida"
no_contiene "usa edge y no junction" 'gpu-alta' "$salida"
no_contiene "una GPU suspendida no se consulta" '^nvidia-smi' "$salida"
contiene "cerca del umbral sondea cada 15 s" '^espera 15$' "$salida"

salida=$(correr 40 "echo active > '$S/pci/0000:02:00.0/power/runtime_status'; echo ' 91' > '$T/nvidia'" \
                   "echo '[N/A]' > '$T/nvidia'")
contiene "en reposo sondea cada 60 s" '^espera 60$' "$salida"
contiene "NVIDIA despierta: se pregunta solo por la suya" '^nvidia-smi -i 0000:02:00\.0 ' "$salida"
contiene "la GPU más caliente manda" 'GPU sobrecalentada: 91°C' "$salida"
echo suspending > "$S/pci/0000:02:00.0/power/runtime_status"
no_contiene "a medio suspender tampoco" '^nvidia-smi' "$(correr 40)"

echo '{"tempMonitor":false}' > "$CASA/.config/gigishell/preferences.json"
igual "desactivado en Ajustes: sale sin sondear" "" "$(correr 95)"
fin
