#!/usr/bin/env bash
# Pruebas de usb-open.sh: bash tests/hypr/scripts/usb-open.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades basename sed awk
MONTAJES=$T/mounts
anotar notify-send
falso setsid '[[ $1 == -w ]] && shift; exec "$@"'
anotar gio dolphin
falso lsblk "printf '%s\n' \"\$(< '$T/lsblk')\""
# udisksctl mount: monta en $T/media/<nombre con espacio>, escapado como lo hace el kernel.
falso udisksctl "
echo \"udisksctl \$1 \$3\" >> '$REG'
[[ -e '$T/no-monta' ]] && { echo 'Error mounting: unknown filesystem type' >&2; exit 1; }
printf '%s %s vfat rw 0 0\n' \"\$3\" '$T/media/MI\\040USB' >> '$MONTAJES'"
utilidades mkdir
mkdir -p "$T/sys/class/block/sdz" "$T/media/MI USB" "$T/media/OTRO"
copiar usb-open.sh '/sys/class/block/' "$T/sys/class/block/" /proc/mounts "$MONTAJES"

abrir() {   # $1 = salida de lsblk -P, $2 = montajes, resto = argumentos
    printf '%s\n' "$1" > "$T/lsblk"
    printf '%s' "$2" > "$MONTAJES"
    shift 2
    limpiar_registro
    aislado "$COPIA" "$@"
}
fila() { printf 'NAME="%s" SIZE="%s" FSTYPE="%s" TYPE="%s"\n' "$@"; }

varias="$(fila sdz 9000 '' disk; fila sdz1 100 vfat part; fila sdz2 5000 ext4 part; fila sdz3 8000 crypto_LUKS part; fila sdz4 7000 swap part)"

# ── Qué partición se elige ───────────────────────────────────────────────────
abrir "$varias" '' sdz
contiene "monta la mayor con sistema de ficheros, sin LUKS ni swap" '^udisksctl mount /dev/sdz2$' "$(registro)"
contiene "abre la ruta desescapada, con su espacio" "^gio open $T/media/MI USB\$" "$(registro)"

abrir "$varias" "/dev/sdz1 $T/media/OTRO vfat rw 0 0"$'\n' sdz
no_contiene "con una ya montada no monta otra" '^udisksctl mount' "$(registro)"
contiene "abre la ya montada" "^gio open $T/media/OTRO\$" "$(registro)"

abrir "$(fila sdz 9000 exfat disk)" '' /dev/sdz
contiene "pendrive sin tabla de particiones" '^udisksctl mount /dev/sdz$' "$(registro)"

# ── --montar no abre nada ────────────────────────────────────────────────────
abrir "$varias" '' --montar sdz
contiene "monta" '^udisksctl mount /dev/sdz2$' "$(registro)"
no_contiene "sin gestor de archivos" '^(gio|dolphin)' "$(registro)"

# ── Fallos ───────────────────────────────────────────────────────────────────
abrir "$(fila sdz 9000 '' disk; fila sdz1 100 swap part)" '' sdz
igual "sin nada montable" "usb.abrir-sin-volumen" "$(eventos)"

: > "$T/no-monta"
abrir "$varias" '' sdz
igual "el montaje falla: solo el aviso" "usb.abrir-fallo-montaje" "$(eventos)"
no_contiene "y no abre" '^gio' "$(registro)"
rm -f "$T/no-monta"

falso udisksctl "echo 'Mounted /dev/sdz2 at $T/media/OTRO.'"
abrir "$varias" '' sdz
igual "sin montaje visible no toma la ruta del mensaje" usb.abrir-fallo-montaje "$(eventos)"
no_contiene "y no abre el gestor" '^(gio|dolphin)' "$(registro)"

falso gio 'exit 1'
abrir "$varias" '/dev/sdz2 '"$T"/media/MI'\040USB ext4 rw 0 0'$'\n' sdz
contiene "sin app para carpetas cae en dolphin" "^dolphin $T/media/MI USB\$" "$(sleep 0.5; registro)"

abrir "$varias" '' sdq
igual "disco que ya no está" "usb.abrir-sin-dispositivo" "$(eventos)"
fin
