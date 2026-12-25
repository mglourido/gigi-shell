#!/usr/bin/env bash
# Pruebas de usb-repair.sh: bash tests/hypr/scripts/usb-repair.test.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades basename grep mkdir rm
MONTAJES=$T/mounts
MARCA=$RUN/gigishell-usb-sucios/1111-AAAA
anotar notify-send
falso lsblk '[[ $2 == UUID ]] && echo 1111-AAAA; [[ $2 == FSTYPE ]] && echo exfat; [[ $2 == LABEL ]] && echo DATOS; true'
falso udisksctl "
echo \"udisksctl \$1 \$3\" >> '$REG'
[[ \$1 == unmount && -e '$T/ocupado' ]] && { echo 'Error: target is busy' >&2; exit 1; }
exit 0"
falso busctl "
a=\"\$*\"; a=\${a##*block_devices/}; echo \"busctl \${a%% *}\" >> '$REG'
[[ -e '$T/revienta' ]] && { echo 'Error: fsck.exfat not found' >&2; exit 1; }
if [[ -e '$T/incompleta' ]]; then echo 'b false'; else echo 'b true'; fi"
mkdir -p "$T/dev"; : > "$T/dev/sdz1"
# -b exige un nodo de bloque de verdad: en la prueba basta con que exista.
copiar usb-repair.sh /proc/mounts "$MONTAJES" '[[ -b "$dev" ]]' "[[ -e '$T/dev/'\"\$part\" ]]"

reparar() {   # $1 = montajes
    printf '%s' "$1" > "$MONTAJES"
    limpiar_registro
    aislado "$COPIA" "${2:-/dev/sdz1}"
}
montado=$'/dev/sdz1 /run/media/u/DATOS exfat rw 0 0\n'

reparar "$montado"; igual "reparado: código" 0 $?
igual "desmonta, repara y vuelve a montar" $'udisksctl unmount /dev/sdz1\nbusctl sdz1\nudisksctl mount /dev/sdz1' "$(grep -E '^(udisksctl|busctl)' "$REG")"
igual "avisos" "usb.reparando usb.reparado" "$(eventos)"

reparar ''
no_contiene "lo que no estaba montado no se monta" '^udisksctl' "$(registro)"

: > "$T/incompleta"
reparar "$montado"
contiene "incompleta: remonta lo que desmontó" '^udisksctl mount' "$(registro)"
igual "incompleta: aviso" "usb.reparando usb.reparacion-incompleta" "$(eventos)"
[[ -e $MARCA ]] || fallo "incompleta: queda marcado como sucio"
rm "$T/incompleta"
reparar ''
[[ -e $MARCA ]] && fallo "al quedar limpio se quita la marca"

: > "$T/revienta"
reparar "$montado"; igual "fallo de udisks: código" 1 $?
contiene "fallo de udisks: remonta" '^udisksctl mount' "$(registro)"
contiene "dice qué paquete falta" 'exfatprogs' "$(registro)"
rm "$T/revienta"

: > "$T/ocupado"
reparar "$montado"; igual "en uso: código" 1 $?
no_contiene "en uso: no se repara nada" '^busctl' "$(registro)"
igual "en uso: aviso" "usb.reparar-en-uso" "$(eventos)"
rm "$T/ocupado"

reparar '' /dev/sdq9
igual "sin dispositivo" "usb.reparar-sin-dispositivo" "$(eventos)"
no_contiene "sin dispositivo no llama a udisks" '^(busctl|udisksctl)' "$(registro)"
fin
