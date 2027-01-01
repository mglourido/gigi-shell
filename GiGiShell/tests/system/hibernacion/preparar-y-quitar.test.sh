#!/usr/bin/env bash
# Preparar y quitar la hibernación: qué le hacen a /etc/fstab y a la línea del kernel en GRUB.
# Corre sobre una raíz falsa y sin la comprobación de root.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/hibernacion
utilidades bash dirname mktemp rm sed chmod awk cp date grep tail stat cmp mkdir cat truncate du cut find
R=$T/raiz
rutas=('/etc/' "$R/etc/" '/boot/' "$R/boot/" '/usr/local/' "$R/usr/local/" '/proc/' "$R/proc/"
    'SWAP_SUBVOL=/swap' "SWAP_SUBVOL=$R/swap")
copiar gigishell-hibernacion-setup.sh '[[ $EUID -eq 0 ]] ||' 'true ||' \
    '$DIRECTORIO_SCRIPT/../../bin/' "$T/guion/" "${rutas[@]}"
PREPARAR=$COPIA
copiar gigishell-hibernacion-quitar.sh '[[ $EUID -eq 0 ]] ||' 'true ||' \
    '/etc/' "$R/etc/" '/boot/' "$R/boot/" 'SWAP_SUBVOL=/swap' "SWAP_SUBVOL=$R/swap"
QUITAR=$COPIA
cp "$GUIONES/sudoers-gigishell-hibernacion" "$GUIONES/gigishell-hibernacion.sh" "$T/guion/"
printf 'sudoers_buscar_directorios() { printf "%%s\\n" %q; }\ndestino_servicio() { printf "%%s\\n" %q; }\n' \
    "$R/etc/sudoers.d" "$R/etc/sudoers.d/gigishell-hibernacion" > "$T/guion/rutas-servicios.sh"
printf 'exit 0\n' > "$T/guion/instalar-regla-sudoers.sh"

anotar install systemctl swapon swapoff mkinitcpio visudo
falso findmnt "case \$* in *FSTYPE*) echo btrfs ;; *) echo 1111-AAAA ;; esac"
falso blkid 'echo swap'
falso btrfs "case \$* in 'inspect-internal map-swapfile'*) echo 4242 ;; 'subvolume delete'*) rm -r \"\$3\" ;; esac"
falso grub-mkconfig "cat '$R/etc/default/grub' > \"\$2\"; echo grub-mkconfig >> '$REG'"
GRUB=$R/etc/default/grub FSTAB=$R/etc/fstab NUEVO='resume=UUID=1111-AAAA resume_offset=4242'
montar() {   # línea GRUB_CMDLINE_LINUX_DEFAULT
    rm -rf "${R:?}"
    mkdir -p "$R/etc/default" "$R/boot/grub" "$R/proc" "$R/swap"
    truncate -s 1G "$R/swap/swapfile"   # disperso: no ocupa
    echo 'MemTotal: 1024 kB' > "$R/proc/meminfo"
    printf 'UUID=1111-AAAA / btrfs defaults 0 0\n' > "$FSTAB"
    printf 'GRUB_TIMEOUT=5\n%s\n' "$1" > "$GRUB"
}
preparar() { limpiar_registro; aislado SUDO_USER=alguien GIGISHELL_SWAP_GIB=1 "$PREPARAR" >"$T/out" 2>&1; rc=$?; }
quitar() { limpiar_registro; aislado "$QUITAR" >"$T/out" 2>&1; rc=$?; }
linea() { grep '^GRUB_CMDLINE_LINUX_DEFAULT=' "$GRUB"; }
copias() { ( shopt -s nullglob; set -- "$GRUB".gigishell.bak.*; echo $# ); }

montar "GRUB_CMDLINE_LINUX_DEFAULT='nowatchdog quiet resume=UUID=viejo resume_offset=1 splash'"
preparar
igual "preparar" 0 "$rc"
igual "conserva parámetros y cambia el resume viejo" \
    "GRUB_CMDLINE_LINUX_DEFAULT=\"nowatchdog quiet splash $NUEVO\"" "$(linea)"
veces "una entrada en fstab" 1 "^$R/swap/swapfile none swap" "$(cat "$FSTAB")"
contiene "regenera grub.cfg" '^grub-mkconfig' "$(registro)"
preparar
veces "repetir no duplica fstab" 1 swapfile.none "$(cat "$FSTAB")"
no_contiene "ni regenera sin cambios" 'grub-mkconfig' "$(registro)"
quitar
igual "quitar" 0 "$rc"
igual "la línea vuelve sin resume" 'GRUB_CMDLINE_LINUX_DEFAULT="nowatchdog quiet splash"' "$(linea)"
igual "fstab como estaba" "UUID=1111-AAAA / btrfs defaults 0 0" "$(grep . "$FSTAB")"
[[ ! -e $R/swap/swapfile ]] || fallo "borra el swapfile"

montar "GRUB_CMDLINE_LINUX_DEFAULT=\"GRUB_CMDLINE_LINUX_DEFAULT='quiet loglevel=3' nvidia_drm.modeset=1\""
preparar
igual "valor anidado dentro de sí mismo: se desanida" \
    "GRUB_CMDLINE_LINUX_DEFAULT=\"quiet loglevel=3 nvidia_drm.modeset=1 $NUEVO\"" "$(linea)"

# Una línea que no se sabe leer entera no se reescribe: se perderían sus parámetros.
for rara in 'GRUB_CMDLINE_LINUX_DEFAULT=quiet' \
    'GRUB_CMDLINE_LINUX_DEFAULT="quiet splash" # mío' \
    "GRUB_CMDLINE_LINUX_DEFAULT='quiet acpi_osi=\"Linux x\"'" \
    'GRUB_CMDLINE_LINUX_DEFAULT="quiet acpi_osi=\"Linux x\""'; do
    montar "$rara"; preparar
    igual "no toca: $rara" "$rara" "$(linea)"
    contiene "y dice qué añadir a mano ($rara)" "$NUEVO" "$(cat "$T/out")"
done
montar 'GRUB_CMDLINE_LINUX_DEFAULT="quiet" # resume=x'
quitar
igual "quitar tampoco la rompe" 'GRUB_CMDLINE_LINUX_DEFAULT="quiet" # resume=x' "$(linea)"
contiene "y lo avisa" 'a mano' "$(cat "$T/out")"

montar 'GRUB_CMDLINE_LINUX_DEFAULT="quiet"'; truncate -s 1M "$R/swap/swapfile"
preparar
igual "swapfile pequeño: se detiene antes de tocar el arranque" '1 GRUB_CMDLINE_LINUX_DEFAULT="quiet" 0' \
    "$rc $(linea) $(copias)"
fin
