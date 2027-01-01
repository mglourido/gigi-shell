#!/usr/bin/env bash
# Pruebas de actualizar-firmas.sh: bash tests/hypr/scripts/actualizar-firmas.test.sh
# Contrato: --auto nunca avisa y solo descarga si toca. sudo y el ayudante son falsos.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash date stat mkdir dirname jq flock
anotar notify-send
falso sudo "echo \"sudo \$*\" >> '$REG'; [[ -f '$T/err' ]] && { printf '%s\n' \"\$(< '$T/err')\" >&2; exit 1; }; exit 0"
printf '#!%s\n' "$BASH_REAL" > "$T/ayudante"; chmod +x "$T/ayudante"
mkdir "$T/db"
copiar actualizar-firmas.sh /usr/local/bin/gigishell-clamav-update "$T/ayudante" /var/lib/clamav/ "$T/db/"
MARCA=$CASA/.cache/gigishell/firmas-auto
SEC=$CASA/.config/gigishell/security.json
correr() { limpiar_registro; aislado "$COPIA" "$@"; }
descarga() { grep -c "^sudo -n $T/ayudante update\$" "$REG"; }

correr --auto; igual "sin base: descarga" 1 "$(descarga)"
igual "y no avisa de nada" "" "$(eventos)"
correr --auto; igual "antirrebote: no repite en la misma hora" 0 "$(descarga)"

limpiar_registro; aislado XDG_CACHE_HOME="$T/xdg" "$COPIA" --auto
igual "la marca por defecto no se aplica a la caché XDG" 1 "$(descarga)"
[[ -s "$T/xdg/gigishell/firmas-auto" ]] || fallo "no guardó la marca XDG"
limpiar_registro; aislado XDG_CACHE_HOME="$T/xdg" "$COPIA" --auto
igual "el antirrebote lee la misma marca XDG" 0 "$(descarga)"

: > "$T/db/daily.cvd"; rm "$MARCA"
correr --auto; igual "base de hoy: no descarga" 0 "$(descarga)"
touch -d '3 days ago' "$T/db/daily.cvd"
echo basura > "$MARCA"
correr --auto; igual "base vieja y marca corrupta: descarga" 1 "$(descarga)"

rm "$MARCA"; echo '{"clamavAutoUpdate":false}' > "$SEC"
correr --auto; igual "apagado: --auto no hace nada" "" "$(registro)"
correr; igual "a mano sí, aunque esté apagado" 1 "$(descarga)"
igual "a mano avisa" "antivirus.actualizando antivirus.firmas-actualizadas" "$(eventos)"
rm "$SEC"

echo 'sudo: a password is required' > "$T/err"
correr; igual "fallo: código" 1 $?
contiene "explica que falta la regla" 'gigishell-clamav.*install.sh' "$(registro)"
rm "$MARCA"; correr --auto
igual "--auto tampoco avisa al fallar" "" "$(eventos)"

rm "$T/ayudante"
correr; igual "sin ayudante: código" 3 $?
igual "sin ayudante: aviso" antivirus.falta-ayudante "$(eventos)"
fin
