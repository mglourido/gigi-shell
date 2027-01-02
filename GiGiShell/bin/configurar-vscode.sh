#!/usr/bin/env bash
# Fija password-store de VS Code sin reemplazar el JSONC de usuario; contexto: docs/SETUP.md.
set -euo pipefail

modo="${1:-aplicar}"
case "$modo" in
  aplicar|--check) ;;
  *) printf 'uso: %s [aplicar|--check]\n' "${0##*/}" >&2; exit 2 ;;
esac

archivo="${VSCODE_ARGV_JSON:-$HOME/.vscode/argv.json}"
almacen="${VSCODE_PASSWORD_STORE:-basic}"

# Ignora ejemplos comentados; con `set -e`, grep sin coincidencias debe devolver éxito.
valor_actual() {
  [[ -f "$archivo" ]] || return 0
  sed -e 's://.*::' "$archivo" \
    | { grep -o '"password-store"[[:space:]]*:[[:space:]]*"[^"]*"' || true; } \
    | tail -n1 \
    | sed -e 's/.*"\([^"]*\)"$/\1/'
  return 0
}

actual="$(valor_actual)"

if [[ "$modo" == --check ]]; then
  if [[ "$actual" == "$almacen" ]]; then
    exit 0
  fi
  if [[ ! -f "$archivo" ]]; then
    echo "ERROR: no existe $archivo (¿VS Code no se ha abierto nunca?); password-store sin fijar." >&2
  else
    printf 'ERROR: %s password-store=%q; esperado %q\n' "$archivo" "$actual" "$almacen" >&2
  fi
  exit 1
fi

if [[ "$actual" == "$almacen" ]]; then
  echo "VS Code ya usa password-store=$almacen; no toco $archivo."
  exit 0
fi

mkdir -p "${archivo%/*}"

# VS Code completará este JSONC mínimo con sus comentarios y crash-reporter-id al arrancar.
if [[ ! -f "$archivo" ]]; then
  printf '{\n\t"password-store": "%s"\n}\n' "$almacen" > "$archivo"
  echo "Creado $archivo con password-store=$almacen."
  exit 0
fi

cp -p "$archivo" "$archivo.bak"

if [[ -n "$actual" ]]; then
  # La clave está con otro valor: se sustituye en su sitio, sin mover nada más.
  sed -i 's/\("password-store"[[:space:]]*:[[:space:]]*\)"[^"]*"/\1"'"$almacen"'"/' "$archivo"
else
  # Inserta antes de la llave final y coloca la coma tras el último código, no tras comentarios.
  awk -v almacen="$almacen" '
    # Localiza el último carácter de código; JSONC permite comentarios dentro del fichero.
    function fin_codigo(t,   i, c, par, cadena, fin) {
      for (i = 1; i <= length(t); i++) {
        c = substr(t, i, 1); par = substr(t, i, 2)
        if (bloque) {
          if (par == "*/") { bloque = 0; i++ }
        } else if (cadena) {
          if (c == "\\") i++
          else if (c == "\"") cadena = 0
          fin = i
        } else if (par == "//") break
        else if (par == "/*") { bloque = 1; i++ }
        else {
          if (c == "\"") cadena = 1
          if (c !~ /[[:space:]]/) fin = i
        }
      }
      return fin + 0
    }
    { lineas[NR] = $0 }
    END {
      cierre = 0
      for (i = NR; i >= 1; i--) if (lineas[i] ~ /^[[:space:]]*}[[:space:]]*$/) { cierre = i; break }
      if (cierre == 0) { print "SIN_CIERRE" > "/dev/stderr"; exit 1 }
      ultima = 0
      for (i = 1; i < cierre; i++) {
        fin[i] = fin_codigo(lineas[i])
        if (fin[i]) ultima = i
      }
      for (i = 1; i < cierre; i++) {
        codigo = substr(lineas[i], 1, fin[i])
        # La coma debe preceder a cualquier comentario final.
        if (i == ultima && codigo !~ /[,{]$/)
          print codigo "," substr(lineas[i], fin[i] + 1)
        else
          print lineas[i]
      }
      print ""
      print "\t// Fijado por GiGiShell; contexto: docs/SETUP.md."
      print "\t\"password-store\": \"" almacen "\""
      for (i = cierre; i <= NR; i++) print lineas[i]
    }
  ' "$archivo.bak" > "$archivo" || {
    mv -f "$archivo.bak" "$archivo"
    echo "ERROR: no encontré la llave de cierre en $archivo; lo dejo como estaba." >&2
    exit 1
  }
fi

# Verificación después de escribir: un sed/awk que no encaje dejaría el fichero intacto
# sin dar error, y el cartel seguiría saliendo en cada arranque sin que nadie lo supiera.
if [[ "$(valor_actual)" != "$almacen" ]]; then
  mv -f "$archivo.bak" "$archivo"
  echo "ERROR: no pude fijar password-store en $archivo; restaurada la copia previa." >&2
  exit 1
fi

rm -f "$archivo.bak"
echo "VS Code configurado: password-store=$almacen en $archivo (surte efecto al reiniciar VS Code)."
