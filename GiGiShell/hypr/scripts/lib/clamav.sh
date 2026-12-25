# shellcheck shell=bash
# lib/clamav.sh — cómo se llama a clamscan y qué significa lo que responde. Se SOURCEA.
#
# ClamAV da por LIMPIO («OK», código 0) lo que supera sus límites (tamaño, tiempo, ficheros,
# anidamiento) y los comprimidos con contraseña. Estas opciones hacen que lo diga, con una línea
# `Heuristics.… FOUND` que NO es malware: es «sin analizar». Las mismas opciones están en
# eventd/src/clamav.rs (`OPCIONES`): si cambian aquí, cambiarlas allí.

# shellcheck disable=SC2034
CLAMSCAN=(clamscan --no-summary --max-filesize=2147483647 --max-scansize=2147483647
    --max-files=1000000 --max-recursion=100 --alert-exceeds-max=yes --alert-encrypted-archive=yes)

_CLAMAV_SIN_ANALIZAR=': Heuristics\.(Limits\.Exceeded|Encrypted\.)[^:]* FOUND$'

# Amenazas de verdad, una por línea.
clamav_amenazas() { grep -a ' FOUND$' <<< "$1" | grep -avE "$_CLAMAV_SIN_ANALIZAR"; }

# Lo que no se pudo mirar entero, una línea por archivo.
clamav_sin_analizar() { grep -aE "$_CLAMAV_SIN_ANALIZAR" <<< "$1"; }

# clamav_veredicto <salida> <código> → amenaza | incierto | error | limpio
# El motivo se mira ANTES que el código: un archivo de más de 2 GB sale con código 2, el mismo
# que da la falta de firmas.
clamav_veredicto() {
    if [[ -n "$(clamav_amenazas "$1")" ]]; then echo amenaza
    elif [[ -n "$(clamav_sin_analizar "$1")" ]]; then echo incierto
    elif (( $2 != 0 )); then echo error
    else echo limpio
    fi
}
