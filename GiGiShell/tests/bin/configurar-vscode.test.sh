#!/usr/bin/env bash
# configurar-vscode.sh: edita un JSON con comentarios sin romperlo.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades sed grep tail awk mkdir cp mv rm cat
copiar configurar-vscode.sh
ARGV=$CASA/.vscode/argv.json
poner() { mkdir -p "${ARGV%/*}"; printf '%s\n' "$1" > "$ARGV"; }
correr() { aislado "$COPIA" "$@" >/dev/null 2>&1; rc=$?; }
# Valor de una clave leyendo el JSONC como JSON (falla si el fichero quedó inválido).
valor() {
    python3 - "$ARGV" "$1" <<'PY'
import json, re, sys
texto = open(sys.argv[1]).read()
limpio = re.sub(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/', lambda m: m.group(1) or "", texto, flags=re.S)
print(json.loads(limpio).get(sys.argv[2], "(falta)"))
PY
}

rm -rf "${CASA:?}/.vscode"
correr --check
igual "sin fichero: --check falla y no lo crea" "1 no" "$rc $([[ -e $ARGV ]] && echo si || echo no)"
correr
igual "sin fichero: lo crea" "basic" "$(valor password-store)"

# Como lo deja VS Code: comentarios, ejemplo comentado y sin coma final.
poner '// Cabecera
{
	// "password-store": "gnome-libsecret",
	"enable-crash-reporter": true,

	// No editar.
	"crash-reporter-id": "0000"
}'
correr --check
igual "el ejemplo comentado no cuenta" 1 "$rc"
correr
igual "inserta la clave" "basic" "$(valor password-store)"
igual "conserva lo que había" "0000" "$(valor crash-reporter-id)"
antes=$(cat "$ARGV"); correr
igual "segunda pasada: idéntico" "$antes" "$(cat "$ARGV")"
correr --check
igual "--check en verde" 0 "$rc"

poner '{
	"crash-reporter-id": "0000" // el mío
}'
correr
igual "comentario al final de la línea: la coma va antes" "basic 0000" "$(valor password-store) $(valor crash-reporter-id)"
contiene "conserva el comentario" '// el mío' "$(cat "$ARGV")"

poner '{
	"proxy": "http://equipo.invalid:1"
}'
correr
igual "// dentro de una cadena no es comentario" "http://equipo.invalid:1 basic" "$(valor proxy) $(valor password-store)"

poner '{
	"a": 1
	/* ver https://ejemplo.invalid/doc */
}'
correr
igual "comentario de bloque con // detrás de la última propiedad" "1 basic" "$(valor a) $(valor password-store)"

poner '{
	"a": /* antes */ 1 /* después */
	/*
	 * varias líneas
	 */
}'
correr
igual "comentarios de bloque en medio y en varias líneas" "1 basic" "$(valor a) $(valor password-store)"

poner '{
	"password-store": "gnome",
	"x": 1
}'
correr
igual "sustituye otro valor en su sitio" "basic 1" "$(valor password-store) $(valor x)"

poner '{ "x": 1 }'
correr
igual "sin llave de cierre reconocible: error y sin cambios" '1 { "x": 1 }' "$rc $(cat "$ARGV")"
igual "sin copias sobrantes" "argv.json" "$(ls -A "${ARGV%/*}")"
fin
