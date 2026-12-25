#!/usr/bin/env bash
# Pruebas de lib/clamav.sh: bash tests/hypr/scripts/lib/clamav.test.sh
set -u
# shellcheck source=../../../../hypr/scripts/lib/clamav.sh
source "$(dirname "$(readlink -f "$0")")/../../../../hypr/scripts/lib/clamav.sh"
fallos=0
comprobar() {   # $1 esperado  $2 código  $3 salida
    local r; r=$(clamav_veredicto "$3" "$2")
    [[ "$r" == "$1" ]] || { echo "FALLO: esperaba $1 y dio $r con: $3"; fallos=$((fallos + 1)); }
}
comprobar limpio   0 '/d/a.txt: OK'
comprobar amenaza  1 '/d/e.com: Eicar-Test-Signature FOUND'
comprobar incierto 1 '/d/c.zip: Heuristics.Encrypted.Zip FOUND'
comprobar incierto 1 '/d/h.zip: Heuristics.Limits.Exceeded.MaxRecursion FOUND'
comprobar incierto 2 $'/d/g.bin: Heuristics.Limits.Exceeded.MaxFileSize FOUND\n/d/g.bin: Virus(es) detected ERROR'
comprobar amenaza  1 $'/d/c.zip: Heuristics.Encrypted.Zip FOUND\n/d/e.com: Eicar-Test-Signature FOUND'
comprobar amenaza  1 '/d/Heuristics.Encrypted.Zip: Eicar-Test-Signature FOUND'
comprobar limpio   0 '/d/informe FOUND.txt: OK'
comprobar error    2 ''
(( fallos == 0 )) && echo "clamav.sh: todo bien"
exit "$(( fallos > 0 ))"
