#!/usr/bin/env bash
# gigishell-clamav-update: actualiza dejando el servicio como estaba; `purge` no sigue enlaces.
source "$(dirname "$(readlink -f "$0")")/../../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/system/clamav
utilidades find date
copiar gigishell-clamav-update.sh '/var/lib/clamav' "$T/db"
# servicio ACTIVO(0|1)
servicio() {
    falso systemctl "echo \"systemctl \$*\" >> '$REG'
case \$1 in show) echo LoadState=loaded ;; is-active) exit $(( ! $1 )) ;; esac"
}
correr() { limpiar_registro; SALIDA=$(aislado "$COPIA" "$@" 2>"$T/err"); rc=$?; }
ordenes() { grep -E '^freshclam|^systemctl (start|stop)' "$REG" | sed 's/ clamav-freshclam.service//' | xargs; }
utilidades grep sed xargs
anotar freshclam

servicio 1; correr update
igual "activo: parar, actualizar, arrancar" "systemctl stop freshclam --stdout systemctl start" "$(ordenes)"
servicio 0; correr update
igual "parado: se queda parado" "freshclam --stdout" "$(ordenes)"
servicio 1; falso freshclam "echo freshclam >> '$REG'; exit 1"
correr update
igual "freshclam falla: sale con error" 1 "$rc"
igual "y restaura el servicio" "systemctl stop freshclam systemctl start" "$(ordenes)"

mkdir -p "$T/db/tmp.x" "$T/fuera"; touch "$T/db/main.cvd" "$T/db/tmp.x/a" "$T/fuera/dato"
ln -s "$T/fuera" "$T/db/enlace"
correr purge
igual "purge" 0 "$rc"
[[ ! -e $T/db/main.cvd && -e $T/db/tmp.x/a && -e $T/fuera/dato && -L $T/db/enlace ]] ||
    fallo "purge borra solo ficheros de primer nivel"
rm -r "$T/db"; ln -s "$T/fuera" "$T/db"
correr purge
igual "la carpeta es un enlace: no borra" "1 si" "$rc $([[ -e $T/fuera/dato ]] && echo si || echo no)"
correr
igual "sin verbo" 2 "$rc"
fin
