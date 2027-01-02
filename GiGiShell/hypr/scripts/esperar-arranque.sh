#!/usr/bin/env bash
# esperar-arranque.sh <mínimo_s> <máximo_s> espera a que systemd termine y haya ruta por defecto.
# Nunca sale antes del mínimo y siempre vence en el máximo, incluso sin red. Es una espera:
# devuelve 0 siempre; `boot-healthcheck.sh` decide si hay un problema.
# Decisión y uso en docs/hyprland-modulos/monitores/boot-healthcheck.md.

minimo=${1:-3}
maximo=${2:-8}

arranque_terminado() {
    case "$(systemctl is-system-running 2>/dev/null)" in
        initializing|starting) return 1 ;;
    esac
    return 0
}

hay_ruta() { [[ -n "$(ip route show default 2>/dev/null)" ]]; }

sleep "$minimo"

# Décimas de segundo, para no arrastrar aritmética en coma flotante.
restante=$(( (maximo - minimo) * 10 ))
while (( restante > 0 )); do
    arranque_terminado && hay_ruta && break
    sleep 0.5
    restante=$(( restante - 5 ))
done
exit 0
