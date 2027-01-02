#!/usr/bin/env bash
# Bloqueo persistente de cámaras, instalado root-owned; operación: docs/hyprland-modulos/camara/README.md.
# La regla 71 retira `uaccess` entre 70-uaccess y 73-seat-late; el trigger no revoca ACLs en nodos vivos.
# Bloquear impide aperturas nuevas, no cierra descriptores que una app ya tenga abiertos.
set -uo pipefail

REGLA=/etc/udev/rules.d/71-gigishell-camara-bloqueada.rules

nodos() {
    local n=0 dev
    for dev in /dev/video*; do [[ -c $dev ]] && n=$((n + 1)); done
    printf '%d' "$n"
}

# ¿Alguien la tiene abierta AHORA? Se pregunta con `fuser`, igual que hace
# hypr/scripts/camara-monitor.sh; ausente, se calla (nunca se inventa un "sí").
en_uso() {
    command -v fuser >/dev/null 2>&1 || return 1
    local dev
    for dev in /dev/video*; do
        [[ -c $dev ]] || continue
        fuser "$dev" >/dev/null 2>&1 && return 0
    done
    return 1
}

recargar_udev() {
    udevadm control --reload-rules || return 1
    # Reevalúa los nodos presentes; recargar reglas solo afecta a eventos futuros.
    udevadm trigger --action=change --subsystem-match=video4linux || return 1
    # Espera a que udev aplique permisos antes de que la UI vuelva a leer el estado.
    udevadm settle --timeout=5 2>/dev/null || return 1
    return 0
}

case "${1:-}" in
    block)
        # La regla es el estado persistente; se puede quitar desde un TTY si la UI no arranca.
        if ! cat > "$REGLA" <<'EOF'
# Generado por gigishell-camara (GiGiShell). Su PRESENCIA es el interruptor de bloqueo
# de la cámara: para desbloquear se BORRA el fichero (`gigishell-camara unblock`).
#
# El 71 no es decorativo: 70-uaccess.rules pone TAG+="uaccess" y 73-seat-late.rules
# ejecuta el builtin que concede la ACL al usuario de la sesión. Hay que quitar el
# tag entre esas dos. En 99- llegaría tarde y no bloquearía nada, sin dar error.
SUBSYSTEM=="video4linux", TAG-="uaccess", OWNER="root", GROUP="root", MODE="0000"
EOF
        then
            echo "error: no pude crear la regla de bloqueo" >&2
            exit 1
        fi
        if ! chmod 644 "$REGLA"; then
            echo "error: no pude ajustar los permisos de la regla de bloqueo" >&2
            exit 1
        fi
        fallo=0
        recargar_udev || {
            echo "aviso: no pude completar la recarga de udev; comprueba el bloqueo antes de confiar en él" >&2
            fallo=1
        }
        # El trigger no revoca ACLs ya concedidas a los nodos vivos.
        for dev in /dev/video*; do
            [[ -c $dev ]] || continue
            if ! chown root:root "$dev" 2>/dev/null; then
                echo "error: no pude cambiar el propietario de $dev al bloquear" >&2
                fallo=1
            fi
            if ! chmod 000 "$dev" 2>/dev/null; then
                echo "error: no pude retirar los permisos de $dev al bloquear" >&2
                fallo=1
            fi
        done
        (( fallo == 0 )) || exit 1
        en_uso && echo "aviso: una aplicación tiene la cámara abierta; seguirá viéndola hasta que la cierre" >&2
        echo "blocked $(nodos)"
        ;;
    unblock)
        if ! rm -f "$REGLA"; then
            echo "error: no pude retirar la regla de bloqueo" >&2
            exit 1
        fi
        fallo=0
        recargar_udev || {
            echo "aviso: no pude completar la recarga de udev; comprueba el desbloqueo antes de confiar en él" >&2
            fallo=1
        }
        # ⚠️ EL TRIGGER NO DESHACE EL `chmod 000`, y creer que sí dejaba la cámara MUERTA hasta el
        # siguiente arranque —sin un solo error, y con `status` diciendo "unblocked"—. Es la misma
        # asimetría que documenta la cabecera para la ACL, en el otro sentido: udev fija dueño y
        # modo del nodo al CREARLO, y en un evento `change` sobre un nodo que ya existe no vuelve a
        # aplicarlos (medido: tras `unblock` el nodo seguía `c--------- root root`, con la entrada
        # `user:<usuario>:rw-` de la ACL intacta pero `#effective:---` por la máscara). Por eso el
        # bloqueo se hace a mano y el desbloqueo también tiene que deshacerse a mano.
        #
        # `0660 root:video` es lo que dejan `50-udev-default.rules` (`SUBSYSTEM=="video4linux",
        # GROUP="video"`) y el modo por defecto de udev; se reponen los dos porque la regla de
        # bloqueo cambia los dos. Con la máscara otra vez en `rw`, la ACL de sesión que el builtin
        # `uaccess` puso al arrancar vuelve a ser efectiva y la cámara se abre sin reiniciar.
        for dev in /dev/video*; do
            [[ -c $dev ]] || continue
            if ! chown root:video "$dev" 2>/dev/null; then
                echo "error: no pude restaurar el propietario de $dev al desbloquear" >&2
                fallo=1
            fi
            if ! chmod 660 "$dev" 2>/dev/null; then
                echo "error: no pude restaurar los permisos de $dev al desbloquear" >&2
                fallo=1
            fi
        done
        (( fallo == 0 )) || exit 1
        echo "unblocked $(nodos)"
        ;;
    status)
        if [[ -f "$REGLA" ]]; then echo "blocked $(nodos)"; else echo "unblocked $(nodos)"; fi
        ;;
    *)
        echo "uso: gigishell-camara {block|unblock|status}" >&2
        exit 2
        ;;
esac
