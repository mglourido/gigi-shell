#!/usr/bin/env bash
# Pruebas de usb-monitor.sh: bash tests/hypr/scripts/usb-monitor.test.sh
# Se le da un flujo de udev inventado: un enchufe un aviso, hermanos agrupados, nombre al
# desconectar y la marca de «sucio».
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades rm mkdir mv basename sleep
anotar notify-send
USB=/devices/falso/usb9

# evento ACCIÓN SUBSISTEMA DEVTYPE DEVPATH [CLAVE=valor]…
evento() {
    printf 'UDEV  [1.0] %s %s (%s)\nACTION=%s\nSUBSYSTEM=%s\nDEVTYPE=%s\nDEVPATH=%s\n' \
        "$1" "$4" "$2" "$1" "$2" "$3" "$4"
    shift 4
    (( $# )) && printf '%s\n' "$@"
    printf '\n'
}
{
    # Pendrive: el usb_device llega sin propiedades y delata lo que es por su bloque.
    evento add usb usb_device $USB/9-1 ID_MODEL=Pincho_Azul
    evento add block disk $USB/9-1/9-1:1.0/block/sdz ID_BUS=usb DEVNAME=/dev/sdz ID_MODEL=Pincho
    # Un teclado y dos cosas más detrás de un hub.
    evento add usb usb_device $USB/9-2 ID_MODEL=Hub_Falso
    evento add usb usb_device $USB/9-2/9-2.1 ID_MODEL=Teclado_Uno ID_USB_INTERFACES=:030101:
    evento add usb usb_device $USB/9-2/9-2.2 ID_MODEL=Raton_Dos ID_USB_INTERFACES=:030102:
} > "$T/ev1"
{
    # Se tira del hub: el kernel manda un remove por nodo y sin nombre.
    evento remove usb usb_device $USB/9-2/9-2.1
    evento remove usb usb_device $USB/9-2
    evento remove usb usb_device $USB/9-2/9-2.2
    # Enchufar y tirar antes de que venza la espera.
    evento add usb usb_device $USB/9-3 ID_MODEL=Fugaz
    evento remove usb usb_device $USB/9-3
} > "$T/ev2"
# sleep: deja vencer la espera de cada tanda.
falso udevadm "printf '%s\n\n' \"\$(< '$T/ev1')\"; sleep 3; printf '%s\n\n' \"\$(< '$T/ev2')\"; sleep 3"
copiar usb-monitor.sh 'DEFER_SECS=3' 'DEFER_SECS=1'
aislado "$COPIA"

veces "el pendrive da un solo aviso, el de almacenamiento" 1 'event:usb.almacenamiento' "$(registro)"
no_contiene "y ningún «conectado» del mismo enchufe" 'event:usb.conectado.*Pincho' "$(registro)"
conectados=$(grep 'event:usb.conectado' "$REG")
veces "teclado y ratón, un solo aviso agrupado" 1 'usb.conectado' "$conectados"
contiene "con los dos nombres" 'Teclado Uno.*Raton Dos' "$conectados"
desconectados=$(grep 'event:usb.desconectado' "$REG")
contiene "al desconectar el nombre sale de la caché" 'Teclado Uno' "$desconectados"
contiene "de los dos hermanos" 'Raton Dos' "$desconectados"
no_contiene "el hub no cuenta aparte" 'Hub Falso|desconocido' "$desconectados"
contiene "tirar antes de tiempo anuncia la desconexión" 'Fugaz' "$desconectados"
no_contiene "y nunca la conexión" 'Fugaz' "$conectados"

# ── Volumen sucio ────────────────────────────────────────────────────────────
MONTAJES=$T/mounts
: > "$MONTAJES"
MARCA=$RUN/gigishell-usb-sucios/2222-BBBB
falso lsblk 'echo 2222-BBBB'
falso busctl "cat_=\$(< '$T/check'); echo \"\$cat_\""
printf '#!%s\necho "reparar $1" >> %q\n' "$BASH_REAL" "$REG" > "$CASA/.config/hypr/scripts/usb-repair.sh"
chmod +x "$CASA/.config/hypr/scripts/usb-repair.sh"
copiar usb-monitor.sh /proc/mounts "$MONTAJES"
cortar_en $'reset_event\nwhile :; do'
comprobar() {   # $1 = respuesta de Check
    echo "$1" > "$T/check"; limpiar_registro
    aislado GIGISHELL_USB_CHECK_SETTLE_SECS=0 "$BASH_REAL" -c 'source "$1"; check_volume sdz1 DATOS exfat; wait' _ "$COPIA"
}
comprobar 'b false'
[[ -f $MARCA ]] || fallo "sucio: se marca"
contiene "sucio y sin montar: se repara solo" '^reparar /dev/sdz1$' "$(registro)"
comprobar 'b true'
[[ ! -e $MARCA ]] || fallo "comprobado limpio: la marca vieja se quita (el menú no debe ofrecer Reparar)"
no_contiene "limpio: no se repara" 'reparar' "$(registro)"

printf '/dev/sdz1 /run/media/u/DATOS exfat rw 0 0\n' > "$MONTAJES"
comprobar 'b false'
no_contiene "ya montado: ni se comprueba ni se desmonta" 'reparar' "$(registro)"
fin
