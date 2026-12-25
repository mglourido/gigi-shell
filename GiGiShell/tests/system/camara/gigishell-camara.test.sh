#!/usr/bin/env bash
# gigishell-camara: el bloqueo es un fichero de regla udev más los permisos de los nodos vivos.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/camara
utilidades cat rm ln
REGLA=$T/rules.d/71-gigishell-camara-bloqueada.rules
mkdir -p "$T/rules.d" "$T/dev"
# Nodos de carácter falsos; chmod y chown son falsos, así que /dev/null no se toca.
ln -s /dev/null "$T/dev/video0"; ln -s /dev/null "$T/dev/video1"
copiar gigishell-camara.sh '/etc/udev/rules.d' "$T/rules.d" '/dev/video*' "$T/dev/video*"
anotar udevadm chmod chown
falso fuser 'exit 1'
correr() { limpiar_registro; SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }

correr status
igual "sin regla" "unblocked 2" "$SALIDA"
correr block
igual "block" "0 blocked 2" "$rc $SALIDA"
contiene "la regla quita uaccess y los permisos" 'TAG-="uaccess".*MODE="0000"' "$(cat "$REGLA")"
contiene "recarga y repasa los nodos presentes" '^udevadm trigger --action=change --subsystem-match=video4linux$' "$(registro)"
veces "a los nodos ya abiertos hay que quitarles los permisos a mano" 2 '^chmod 000 ' "$(registro)"
correr status
igual "status lee la regla" "blocked 2" "$SALIDA"

falso fuser 'exit 0'
correr block
contiene "avisa si alguien la está usando" 'seguirá viéndola' "$(cat "$T/err")"
correr unblock
igual "unblock" "0 unblocked 2" "$rc $SALIDA"
[[ ! -e $REGLA ]] || fallo "retira la regla"
veces "y deshace el 000: udev no lo hace" 2 '^chmod 660 ' "$(registro)"
veces "con su grupo" 2 '^chown root:video ' "$(registro)"

falso udevadm 'exit 1'
correr block
igual "udev falla: lo dice, pero deja los nodos bloqueados" "1 2" "$rc $(grep -c '^chmod 000' "$REG")"

# 70-uaccess marca el dispositivo y 73-seat-late concede el acceso: la regla va entre las dos.
contiene "número de la regla" '^REGLA=/etc/udev/rules\.d/7[12]-' "$(grep '^REGLA=' "$RAIZ/system/camara/gigishell-camara.sh")"
for r in /usr/lib/udev/rules.d/70-uaccess.rules /usr/lib/udev/rules.d/73-seat-late.rules; do
    [[ ! -d /usr/lib/udev/rules.d || -e $r ]] || fallo "systemd ya no trae $r: revisa el orden de la regla"
done
fin
