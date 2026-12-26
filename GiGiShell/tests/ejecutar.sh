#!/usr/bin/env bash
# Pasa los tests del shell y resume qué funciona. No instala ni cambia nada.
#
#   tests/ejecutar.sh             todos los de esta carpeta (TypeScript, Python, Bash y Lua)
#   tests/ejecutar.sh antivirus   solo los que lleven ese texto en la ruta
#   tests/ejecutar.sh --rust      además, `cargo test` de cada binario (compila: tarda)
#
# Sale con 1 si falla alguno. Lo que no se puede ejecutar aquí (falta node, cargo…) sale como
# OMITIDO, que no es un fallo pero tampoco una comprobación.
set -uo pipefail
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

rust=0 filtro=""
for a in "$@"; do
  case "$a" in
    --rust) rust=1 ;;
    -h|--help) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0"; exit 0 ;;
    -*) echo "Opción desconocida: $a (usa --help)" >&2; exit 2 ;;
    *) filtro="$a" ;;
  esac
done

bien=0 mal=0 omitidos=0
# Tope por fichero: un cambio que deja el código en bucle tiene que salir como fallo, no colgarlo
# todo. `timeout` mata el grupo entero (node lanza un hijo por fichero); a cambio los pone fuera del
# grupo del terminal, así que Ctrl-C se atiende al acabar el test en curso.
trap 'exit 130' INT
probar() {   # $1 nombre; el resto, la orden
  local salida codigo=0 plazo="${PLAZO_TEST:-300}"
  case "$1" in *-real.test.py|*-reales.test.py) plazo="${PLAZO_TEST:-900}" ;; esac   # un escritorio entero en la jaula
  [[ "$1" != *'(Rust)' ]] || plazo="${PLAZO_TEST:-1200}"   # incluye compilar
  salida="$(timeout -k 5 "$plazo" "${@:2}" 2>&1 </dev/null)" || codigo=$?
  if (( codigo == 0 )); then
    printf 'OK       %s\n' "$1"; bien=$((bien + 1))
  else
    printf 'FALLO    %s\n' "$1"; mal=$((mal + 1))
    (( codigo != 124 && codigo != 137 )) || salida+=$'\n'"No ha terminado en $plazo s: se ha cortado."
    printf '%s\n' "$salida" | tail -n 40 | sed 's/^/         /'
  fi
}
omitir() { printf 'OMITIDO  %s (%s)\n' "$1" "$2"; omitidos=$((omitidos + 1)); }

# Node ejecuta TypeScript sin compilar desde la 22.18.
ts=0
[[ "$(node -p '!!process.features.typescript' 2>/dev/null)" == true ]] && ts=1

while IFS= read -r t; do
  [[ "$t" == *"$filtro"* ]] || continue
  case "$t" in
    *.ts) if (( ts )); then probar "$t" node --test "$t"; else omitir "$t" "hace falta node 22.18 o posterior"; fi ;;
    *.py) if command -v python3 >/dev/null; then probar "$t" python3 -B "$t"; else omitir "$t" "falta python3"; fi ;;
    *.sh) probar "$t" bash "$t" ;;
    *.lua) if command -v lua >/dev/null; then probar "$t" lua "$t"; else omitir "$t" "falta lua"; fi ;;
  esac
done < <(find tests -type f \( -name '*.test.ts' -o -name '*.test.py' -o -name '*.test.sh' -o -name '*.test.lua' \) | sort)

if (( rust )); then
  [[ -d "$HOME/.cargo/bin" ]] && PATH="$HOME/.cargo/bin:$PATH"
  for c in */Cargo.toml; do
    crate="${c%/*}"
    [[ "$crate" == *"$filtro"* ]] || continue
    # Desde su carpeta: ahí está el .cargo/config.toml que compila fuera del repo.
    if command -v cargo >/dev/null; then probar "$crate (Rust)" env -C "$crate" cargo test --quiet; else omitir "$crate (Rust)" "falta cargo"; fi
  done
fi

printf '\n%d bien, %d con fallos, %d omitidos.\n' "$bien" "$mal" "$omitidos"
if (( bien + mal + omitidos == 0 )); then echo "Ningún test coincide con «$filtro»." >&2; exit 2; fi
(( mal == 0 ))
