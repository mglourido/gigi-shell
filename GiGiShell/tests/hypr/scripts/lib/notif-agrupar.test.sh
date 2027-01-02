#!/usr/bin/env bash
# lib/notif-agrupar.sh: recuentos, lista y texto literal.
# shellcheck source=../_aislado.sh
source "$(dirname "$(readlink -f "$0")")/../_aislado.sh"
utilidades cat rm sleep grep
falso notify-send "a=\"\$*\"; printf 'notify-send %s\n' \"\${a//\$'\n'/⏎}\" >> '$REG'; [[ \" \$* \" != *' -p '* ]] || echo 77"

correr() {   # el guion llega por stdin
    limpiar_registro
    { printf 'set -e\nsource %q\nsource %q\n' "$LIB/notif.sh" "$LIB/notif-agrupar.sh"; cat; } > "$T/driver.sh"
    aislado "$BASH_REAL" "$T/driver.sh" >"$T/out" 2>"$T/err" || fallo "el driver sale con error" "$(cat "$T/err")"
}

correr <<'FIN'
notif_grupo a disco.casi-lleno critical 100 "Uno" "cosas" "Pre: " " fin"
notif_encolar a "x"
notif_volcar
notif_volcar
FIN
veces "vaciado: volcar dos veces no repite" 1 '^notify-send' "$(registro)"
contiene "un solo evento: título y cuerpo de siempre" 'Uno Pre: x fin -t 100' "$(registro)"

correr <<'FIN'
NOTIF_LISTA=2 NOTIF_CAP=3
notif_grupo sucesos sudo.fallo critical 0 "Fallo" "fallos"
for t in a a a b c d e; do notif_encolar sucesos "$t"; done
notif_volcar
FIN
contiene "cuenta sucesos, no líneas únicas, y resume el resto" '7 fallos · a \(×3\)⏎· b⏎… y 3 más' "$(registro)"

correr <<'FIN'
notif_grupo a usb.conectado normal 100 "Uno" "cosas"
largo=$(printf '%400s' ''); notif_encolar a "${largo// /z}"
notif_volcar
FIN
contiene "recorta textos enormes" ' z{299}… -t' "$(registro)"

# El texto lo ponen otros (nombre de un aparato Bluetooth, etiqueta de un disco): es solo texto.
correr <<FIN
notif_grupo a usb.conectado normal 100 "Uno" "cosas"
t='n\$(echo>$T/inyectado)'; u='a]b[\`echo>$T/inyectado\`'
for x in "\$t" "\$t" "\$u" "\$u"; do notif_encolar a "\$x"; done
notif_volcar
FIN
[[ ! -e "$T/inyectado" ]] || fallo "un texto encolado se ha EJECUTADO"
contiene "y se muestra literal, con su recuento" '4 cosas · n\$\(echo>.*\(×2\)⏎· a\]b\[.*\(×2\)' "$(registro)"
fin
