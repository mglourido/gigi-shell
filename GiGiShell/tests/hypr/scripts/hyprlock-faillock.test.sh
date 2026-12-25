#!/usr/bin/env bash
# hyprlock-faillock.sh: solo tapa el campo cuando pam_faillock bloquearía de verdad.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat date grep awk id
mkdir -p "$T/tally"
echo x > "$T/tally/ana"
# Salida de `faillock --user ana`, con las horas que ponga cada caso.
falso faillock "echo 'ana:'; echo 'When                Type  Source                                           Valid'; cat '$T/fallos'"

AHORA=$(date -d '2030-01-01 12:00:00' +%s)
fallos() {   # <segundos atrás> <V|I> …
    : > "$T/fallos"
    while (( $# )); do
        printf '%s RHOST 192.0.2.1                                        %s\n' "$(date -d "@$(( AHORA - $1 ))" '+%F %T')" "$2" >> "$T/fallos"
        shift 2
    done
}
ver() {   # [línea de faillock.conf]
    printf 'dir = %s\n%s\n' "$T/tally" "${1:-}" > "$T/faillock.conf"
    aislado USER=ana FAILLOCK_CONF="$T/faillock.conf" FAILLOCK_AHORA="$AHORA" "$BASH_REAL" "$GUIONES/hyprlock-faillock.sh"
}
libre=' '

fallos 60 V 50 V 40 V
salida=$(ver)
contiene "tres fallos: tapa con la cuenta atrás (10 min desde el último)" 'Bloqueado · espera 9:20' "$salida"
texto=${salida#*\">}; texto=${texto%</span>}
igual "la tapa mide 33 columnas" 33 "$(LC_ALL=C.UTF-8; printf '%s' "${#texto}")"

fallos 50 V 40 V;            igual "dos fallos no bloquean" "$libre" "$(ver)"
fallos 60 I 50 V 40 V;       igual "los fallos ya invalidados no cuentan" "$libre" "$(ver)"
fallos 2000 V 1900 V 40 V;   igual "fuera de fail_interval no cuentan" "$libre" "$(ver)"
fallos 700 V 650 V 610 V;    igual "bloqueo ya vencido" "$libre" "$(ver)"
fallos 60 V 50 V 40 V;       igual "deny = 0 desactiva" "$libre" "$(ver 'deny = 0')"
contiene "unlock_time = 0" 'hasta reiniciar' "$(ver 'unlock_time = 0')"
contiene "unlock_time = never" 'hasta reiniciar' "$(ver 'unlock_time = never')"
# pam_faillock admite comentarios a final de línea: ignorarlos taparía el campo sin bloqueo.
igual "deny con comentario" "$libre" "$(ver 'deny = 5 # más margen')"
fallos 600 V 599 V 598 V
igual "unlock_time con comentario" "$libre" "$(ver 'unlock_time=60# un minuto')"
: > "$T/fallos";                      igual "sin fallos apuntados" "$libre" "$(ver)"
echo 'basura ilegible' > "$T/fallos"; igual "salida inesperada de faillock" "$libre" "$(ver)"
rm -f "${T:?}/tally/ana"; fallos 1 V 1 V 1 V; igual "sin fichero de cuenta" "$libre" "$(ver)"
fin
