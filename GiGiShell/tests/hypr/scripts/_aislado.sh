# shellcheck shell=bash
# Aislamiento común de las pruebas de hypr/scripts (no es un test: se SOURCEA).
#
# Estos scripts apagan, suspenden, bloquean y notifican: se ejecutan SIEMPRE con `env -i`, un
# HOME y un XDG_RUNTIME_DIR temporales y un PATH que solo tiene falsos y las utilidades inocuas
# que cada prueba pide. Lo que llegan por ruta absoluta (/sys, /proc, /usr/local) se sustituye en
# una COPIA del script con `copiar`, que aborta si el texto a sustituir ya no está.
set -u
RAIZ=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)
GUIONES=$RAIZ/hypr/scripts
T=$(mktemp -d) || exit 1
trap 'rm -rf "${T:?}"' EXIT
BIN=$T/bin CASA=$T/casa RUN=$T/run REG=$T/ordenes.log
LIB=$CASA/.config/hypr/scripts/lib
BASH_REAL=$(command -v bash)
mkdir -p "$BIN" "$LIB" "$RUN" "$T/guion" "$CASA/.config/gigishell"
ln -s "$GUIONES"/lib/*.sh "$LIB"/
: > "$REG"
FALLOS=0

utilidades() {
    local u ruta
    for u in "$@"; do
        ruta=$(type -P "$u") || { echo "FALLO: falta la utilidad $u"; exit 1; }
        ln -sf "$ruta" "${BIN:?}/$u"
    done
}
# falso NOMBRE CUERPO
falso() { rm -f "${BIN:?}/$1"; printf '#!%s\n%s\n' "$BASH_REAL" "$2" > "$BIN/$1"; chmod +x "$BIN/$1"; }
# Un falso que solo apunta cómo lo llamaron (una línea por llamada).
anotar() {
    local n
    for n in "$@"; do falso "$n" "a=\"\$*\"; printf '%s %s\n' $n \"\${a//\$'\n'/⏎}\" >> '$REG'"; done
}
# copiar SCRIPT [viejo nuevo]… → deja en $COPIA el script con las rutas sustituidas.
copiar() {
    local nombre=$1 texto; shift
    texto=$(< "$GUIONES/$nombre")
    while (( $# )); do
        [[ "$texto" == *"$1"* ]] || { echo "FALLO: $nombre ya no contiene: $1"; exit 1; }
        texto=${texto//"$1"/"$2"}
        shift 2
    done
    COPIA=$T/guion/$nombre
    # El shebang va al bash real: en el PATH aislado no hay `env`.
    printf '#!%s\n%s\n' "$BASH_REAL" "${texto#*$'\n'}" > "$COPIA"
    chmod +x "$COPIA"
}
# cortar_en TEXTO → quita de $COPIA desde TEXTO hasta el final (fuera el bucle principal).
cortar_en() {
    local texto
    texto=$(< "$COPIA")
    [[ "$texto" == *"$1"* ]] || { echo "FALLO: el script ya no contiene: $1"; exit 1; }
    printf '%s\n' "${texto%%"$1"*}" > "$COPIA"
}
# Los monitores con bucle esperan con lib/espera.sh: esta copia falsa aplica en cada espera el
# siguiente guion ($T/paso.N) y, cuando no quedan, termina el monitor.
espera_por_pasos() {
    rm -f "${LIB:?}/espera.sh"
    cat > "$LIB/espera.sh" <<FIN
esperar_alineado() {
    echo "espera \$1" >> '$REG'
    n_paso=\$(( \${n_paso:-0} + 1 ))
    [[ -e '$T/paso.'\$n_paso ]] || exit 0
    source '$T/paso.'\$n_paso
}
FIN
}
# pasos GUION… (uno por vuelta a partir de la segunda)
pasos() {
    local i=0 p
    rm -f "${T:?}"/paso.*
    for p in "$@"; do i=$((i + 1)); printf '%s\n' "$p" > "$T/paso.$i"; done
}
# Ejecuta algo dentro del aislamiento, con tope de tiempo. Admite VAR=valor delante.
aislado() {
    timeout "${TOPE:-20}" env -i PATH="$BIN" HOME="$CASA" XDG_RUNTIME_DIR="$RUN" \
        XDG_CONFIG_HOME="$CASA/.config" XDG_CACHE_HOME="$CASA/.cache" LANG=C.UTF-8 "$@"
}
registro() { cat "$REG"; }
limpiar_registro() { : > "$REG"; }
# Los ids de aviso del registro, en orden y en una línea.
eventos() {
    local e salida=""
    while read -r e; do salida+="${e#x-gigishell-event:} "; done < <(grep -o 'x-gigishell-event:[a-z.-]*' "$REG")
    printf '%s' "${salida% }"
}
fallo() { echo "FALLO: $1"; [[ -n "${2:-}" ]] && printf '  %s\n' "${2//$'\n'/$'\n'  }"; FALLOS=$((FALLOS + 1)); }
igual() { [[ "$2" == "$3" ]] || fallo "$1" "esperaba: $2"$'\n'"obtuvo:   $3"; }
# contiene DESCRIPCIÓN REGEX TEXTO
contiene() { grep -Eq -- "$2" <<< "$3" || fallo "$1" "no aparece /$2/ en:"$'\n'"$3"; }
no_contiene() { ! grep -Eq -- "$2" <<< "$3" || fallo "$1" "sobra /$2/ en:"$'\n'"$3"; }
# veces DESCRIPCIÓN N REGEX TEXTO
veces() { local n; n=$(grep -Ec -- "$3" <<< "$4"); (( n == $2 )) || fallo "$1" "esperaba $2 de /$3/ y hay $n:"$'\n'"$4"; }
fin() {
    (( FALLOS == 0 )) && echo "$(basename "$0"): todo bien"
    exit "$(( FALLOS > 0 ))"
}
