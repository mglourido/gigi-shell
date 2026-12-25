#!/usr/bin/env bash
# Pruebas de usb-eject.sh: bash tests/hypr/scripts/usb-eject.test.sh
# Lo que se protege: antes de decir «ya puedes retirarlo» está desmontado TODO lo que cuelga del disco.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades basename sed grep awk tail sort paste
MONTAJES=$T/mounts
anotar notify-send
falso lsof 'exit 0'
# udisksctl: desmontar quita la línea de la tabla falsa; apagar falla si queda algo del disco
# montado, como hace udisksd («The drive in use: Device … is mounted»).
falso udisksctl "
echo \"udisksctl \$1 \$3\" >> '$REG'
case \$1 in
    unmount)
        [[ -e '$T/ocupado' ]] && { echo 'Error unmounting: target is busy' >&2; exit 1; }
        texto=; while IFS= read -r l; do [[ \$l == \"\$3 \"* ]] || texto+=\$l\$'\n'; done < '$MONTAJES'
        printf '%s' \"\$texto\" > '$MONTAJES' ;;
    power-off)
        [[ -e '$T/sin-corte' || -s '$MONTAJES' ]] && { echo 'Error: the drive in use' >&2; exit 1; }
        exit 0 ;;
esac"
# lsblk: la lista de hijos del disco sale de $T/arbol (primera línea, el propio disco). Con -p
# da rutas completas, como el de verdad.
falso lsblk "
[[ \$* == *MODEL* ]] && { echo 'Pendrive Falso  '; exit 0; }
while read -r nombre ruta; do
    if [[ \$1 == *p* ]]; then echo \"\$ruta\"; else echo \"\$nombre\"; fi
done < '$T/arbol'"
mkdir -p "$T/sys/block/sdz"
copiar usb-eject.sh '/sys/block/' "$T/sys/block/" /proc/mounts "$MONTAJES"

expulsar() {   # $1 = árbol, $2 = montajes
    printf '%s\n' "$1" > "$T/arbol"
    printf '%s' "$2" > "$MONTAJES"
    limpiar_registro
    aislado "$COPIA" "${3:-sdz}"
}

# ── Disco con particiones ────────────────────────────────────────────────────
expulsar $'sdz /dev/sdz\nsdz1 /dev/sdz1\nsdz2 /dev/sdz2' $'/dev/sdz1 /run/media/u/A vfat rw 0 0\n/dev/sdz2 /run/media/u/B ext4 rw 0 0\n'
veces "desmonta las dos particiones" 2 '^udisksctl unmount' "$(registro)"
contiene "y apaga el disco" '^udisksctl power-off /dev/sdz$' "$(registro)"
contiene "avisa de expulsado" 'x-gigishell-event:usb.expulsado' "$(registro)"

# ── Pendrive sin tabla de particiones: el fs está montado sobre el propio disco ──
expulsar 'sdz /dev/sdz' $'/dev/sdz /run/media/u/SUELTO vfat rw 0 0\n'
contiene "desmonta el disco pelado" '^udisksctl unmount /dev/sdz$' "$(registro)"
contiene "y solo entonces expulsa" 'x-gigishell-event:usb.expulsado' "$(registro)"
igual "nada queda montado" "" "$(< "$MONTAJES")"

# ── Partición cifrada abierta: se monta como /dev/mapper/…, no como /dev/<nombre> ──
expulsar $'sdz /dev/sdz\nsdz1 /dev/sdz1\nluks-falso /dev/mapper/luks-falso' $'/dev/mapper/luks-falso /run/media/u/CIFRADO ext4 rw 0 0\n'
contiene "desmonta el volumen descifrado" '^udisksctl unmount /dev/mapper/luks-falso$' "$(registro)"

# ── No confunde sdz1 con sdz10 ───────────────────────────────────────────────
expulsar $'sdz /dev/sdz\nsdz1 /dev/sdz1' $'/dev/sdz10 /mnt/x ext4 rw 0 0\n'
no_contiene "sdz10 montada no hace desmontar sdz1" '^udisksctl unmount' "$(registro)"

# ── Volumen ocupado: ni se apaga ni se dice que es seguro ────────────────────
: > "$T/ocupado"
expulsar $'sdz /dev/sdz\nsdz1 /dev/sdz1' $'/dev/sdz1 /run/media/u/A vfat rw 0 0\n'
no_contiene "no apaga con un volumen ocupado" 'power-off' "$(registro)"
igual "solo avisa del fallo" "usb.expulsar-fallo" "$(eventos)"
rm -f "$T/ocupado"

# ── El hub no sabe cortar la alimentación: ya está volcado ───────────────────
: > "$T/sin-corte"
expulsar $'sdz /dev/sdz\nsdz1 /dev/sdz1' $'/dev/sdz1 /run/media/u/A vfat rw 0 0\n'
igual "aviso de desmontado sin corte" "usb.desmontado" "$(eventos)"
rm -f "$T/sin-corte"

# ── Dispositivo que ya no está ───────────────────────────────────────────────
expulsar 'sdz /dev/sdz' '' sdq
igual "disco desaparecido" "usb.expulsar-sin-dispositivo" "$(eventos)"
no_contiene "no toca udisks" '^udisksctl' "$(registro)"
fin
