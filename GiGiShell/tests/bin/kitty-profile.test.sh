#!/usr/bin/env bash
# kitty-profile.sh: elige por batería real, no pisa archivos y vuelve atrás si Kitty no valida.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades mkdir ln mv rm readlink cat
# shellcheck disable=SC2016
copiar kitty-profile.sh '/sys/class/power_supply' "$T/energia" \
    '$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../hypr/scripts/lib' "$LIB"
K=$CASA/.config/kitty
mkdir -p "$K/profiles"; touch "$K/kitty.conf" "$K/profiles/laptop.conf" "$K/profiles/desktop.conf"
falso kitty 'exit 0'
# suministro NOMBRE [clave=valor]…
suministro() {
    local d=$T/energia/$1 p; shift; mkdir -p "$d"
    for p in "$@"; do echo "${p#*=}" > "$d/${p%%=*}"; done
}
correr() { aislado "$COPIA" "$@" >/dev/null 2>&1; rc=$?; }
activo() { readlink "$K/active-profile.conf"; }

suministro AC type=Mains
suministro raton type=Battery scope=Device
correr
igual "la batería de un ratón no hace portátil" profiles/desktop.conf "$(activo)"
suministro BAT0 type=Battery present=0
correr
igual "bahía vacía tampoco" profiles/desktop.conf "$(activo)"
suministro BAT0 type=Battery present=1
correr
igual "batería del sistema: portátil" profiles/laptop.conf "$(activo)"

falso kitty 'exit 1'
correr desktop
igual "perfil que Kitty rechaza: vuelve al anterior" "1 profiles/laptop.conf" "$rc $(activo)"
rm "$K/active-profile.conf"; correr desktop
[[ ! -e "$K/active-profile.conf" && ! -L "$K/active-profile.conf" ]] || fallo "sin anterior, no queda selector"

falso kitty 'exit 0'
echo mio > "$K/active-profile.conf"
correr desktop
igual "un archivo real no se sobrescribe" "1 mio" "$rc $(cat "$K/active-profile.conf")"
fin
