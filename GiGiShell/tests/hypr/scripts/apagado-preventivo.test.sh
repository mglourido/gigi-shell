#!/usr/bin/env bash
# apagado-preventivo.sh: cuándo apaga, cuándo hiberna y cuándo NO debe cerrar nada.
# systemctl, hyprctl, busctl y sleep son falsos: nada se apaga de verdad.
# shellcheck source=_aislado.sh
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades cat rm flock jq grep touch
anotar notify-send sync

BAT=$T/ps/BAT0 HELPER=$T/gigishell-hibernacion
mkdir -p "$BAT"; echo Battery > "$BAT/type"
copiar apagado-preventivo.sh \
    'SUMINISTROS=/sys/class/power_supply' "SUMINISTROS=$T/ps" \
    'local helper=/usr/local/bin/gigishell-hibernacion' "local helper=$HELPER"

# pedir-ags.sh falso: con $T/ags-vivo, la cuenta atrás la «pinta» el overlay.
cat > "$CASA/.config/hypr/scripts/pedir-ags.sh" <<FIN
#!$BASH_REAL
printf 'ags %s\n' "\$*" >> '$REG'
[[ -e '$T/ags-vivo' ]] || exit 1
for a in "\$@"; do [[ \$a == cancelar=* ]] && printf '%s\n' "\${a#cancelar=}" > '$T/orden-cancelar'; done
exit 0
FIN
chmod +x "$CASA/.config/hypr/scripts/pedir-ags.sh"

# sleep falso: instantáneo; en el n-ésimo ejecuta $T/en-sleep.n si existe (lo que pasa «mientras»).
falso sleep "n=0; [[ -e '$T/n' ]] && n=\$(<'$T/n'); n=\$((n+1)); echo \$n > '$T/n'
[[ -e '$T/en-sleep.'\$n ]] && source '$T/en-sleep.'\$n
(( n < 300 )) || { echo 'sleep sin fin' >> '$REG'; kill \$PPID; }"
# busctl falso: $T/bloqueo es lo que logind da como BlockInhibited.
falso busctl "printf 's \"%s\"\n' \"\$([[ -e '$T/bloqueo' ]] && cat '$T/bloqueo')\""
falso systemctl "echo \"systemctl \$*\" >> '$REG'; [[ ! -e '$T/falla-'\$1 ]]"
falso hyprctl "echo \"hyprctl \$*\" >> '$REG'
if [[ \$1 == clients ]]; then [[ -e '$T/cerradas' ]] && echo '[]' || echo '[{\"address\":\"0xaaa\"}]'; else : > '$T/cerradas'; fi"
printf '#!%s\ncat %q\n' "$BASH_REAL" "$T/helper-estado" > "$HELPER"; chmod +x "$HELPER"

preparar() {
    rm -f "${T:?}"/n "${T:?}"/en-sleep.* "${T:?}"/bloqueo "${T:?}"/falla-* "${T:?}"/cerradas \
          "${T:?}"/ags-vivo "${T:?}"/orden-cancelar "${RUN:?}"/*
    echo disponible=si > "$T/helper-estado"
    echo Discharging > "$BAT/status"; echo 3 > "$BAT/capacity"
    limpiar_registro
}
correr() { aislado "$COPIA" 3 "$@" >/dev/null 2>"$T/err"; }
enchufar="echo Charging > '$BAT/status'"
CERRAR='hl\.dsp\.window\.close'

preparar; correr apagar
contiene "apaga: cierra las ventanas" "$CERRAR.*0xaaa" "$(registro)"
contiene "apaga: acaba en poweroff" '^systemctl poweroff$' "$(registro)"
contiene "AGS caído: cuenta atrás por notificación con botón" 'notify-send .*cancelar=Cancelar' "$(registro)"

preparar; echo "$enchufar" > "$T/en-sleep.5"; correr apagar
no_contiene "cargador durante la cuenta: ni cierra ni apaga" "$CERRAR|systemctl" "$(registro)"
contiene "cargador durante la cuenta: avisa de la cancelación" 'bateria\.apagado-cancelado' "$(registro)"

preparar; : > "$T/ags-vivo"; echo "source '$T/orden-cancelar'" > "$T/en-sleep.5"; correr apagar
contiene "con AGS vivo pinta el overlay" '^ags cuenta-atras apagar 60 id=bateria' "$(registro)"
no_contiene "«Cancelar» del overlay: ni cierra ni apaga" "$CERRAR|systemctl" "$(registro)"
contiene "y cierra el overlay" '^ags cuenta-atras-cerrar id=bateria' "$(registro)"

preparar; correr hibernar
contiene "hibernar" '^systemctl hibernate$' "$(registro)"
no_contiene "hibernar no cierra ventanas ni apaga" "$CERRAR|poweroff" "$(registro)"

preparar; echo disponible=no > "$T/helper-estado"; correr hibernar
no_contiene "sin hibernación no se intenta" 'systemctl hibernate' "$(registro)"
contiene "sin hibernación se apaga" '^systemctl poweroff$' "$(registro)"

preparar; : > "$T/falla-hibernate"; correr hibernar
contiene "si hibernar falla, se apaga" '^systemctl poweroff$' "$(registro)"

# Bloqueo de otro programa: no se cierra nada para un apagado que logind va a rechazar.
preparar; echo shutdown > "$T/bloqueo"; echo "$enchufar" > "$T/en-sleep.4"; correr apagar
no_contiene "apagado bloqueado: no cierra ni apaga" "$CERRAR|systemctl" "$(registro)"
contiene "apagado bloqueado: pide desbloquear" 'ags desbloquear-apagado' "$(registro)"
contiene "apagado bloqueado: lo dice" 'apagado bloqueado' "$(registro)"

preparar; echo shutdown > "$T/bloqueo"; echo disponible=no > "$T/helper-estado"; echo "$enchufar" > "$T/en-sleep.62"; correr hibernar
no_contiene "hibernar imposible + apagado bloqueado: no cierra ventanas" "$CERRAR|systemctl poweroff" "$(registro)"

preparar; echo shutdown > "$T/bloqueo"; : > "$T/falla-hibernate"; echo "$enchufar" > "$T/en-sleep.64"; correr hibernar
no_contiene "hibernación fallida + apagado bloqueado: no cierra ventanas" "$CERRAR|systemctl poweroff" "$(registro)"

# Una sola instancia: con el cerrojo cogido no hace nada.
preparar
( exec 8>"$RUN/apagado-preventivo.lock"; flock 8; correr apagar )
igual "segunda instancia: nada" "" "$(registro)"

# La batería en reposo no es un cargador enchufado.
mkdir -p "$T/ps/BAT1"; echo Battery > "$T/ps/BAT1/type"; echo "Not charging" > "$T/ps/BAT1/status"
preparar; correr apagar
contiene "dos baterías, una en reposo: apaga igual" '^systemctl poweroff$' "$(registro)"
preparar; echo "echo Charging > '$T/ps/BAT0/status'" > "$T/en-sleep.5"; correr apagar
no_contiene "dos baterías y cargador puesto: cancela" "$CERRAR|systemctl" "$(registro)"
fin
