#!/usr/bin/env bash
# Pasa los tests del shell y resume qué funciona. No instala ni cambia nada.
#
#   tests/ejecutar.sh             todos los de esta carpeta (TypeScript, Python, Bash y Lua)
#   tests/ejecutar.sh antivirus   solo los que lleven ese texto en la ruta
#   tests/ejecutar.sh --rust      además, `cargo test` de cada binario (compila: tarda)
#
# Las pruebas TypeScript de lógica en tests/ags se ejecutan en paralelo. TRABAJOS_TEST=1
# recupera la ejecución secuencial. Por defecto se lanzan hasta cuatro a la vez,
# según las CPU disponibles.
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

trabajos="${TRABAJOS_TEST:-}"
if [[ -z "$trabajos" ]]; then
  trabajos="$(nproc 2>/dev/null || printf '1\n')"
  if (( trabajos > 4 )); then trabajos=4; fi
fi
if ! [[ "$trabajos" =~ ^[1-9][0-9]*$ ]]; then
  echo "TRABAJOS_TEST debe ser un entero positivo." >&2
  exit 2
fi

bien=0 mal=0 omitidos=0
lanzados=0 recogidos=0
declare -a pids=() nombres=() plazos=()
resultados="$(mktemp -d)" || exit 1

limpiar() {
  local pid
  while IFS= read -r pid; do
    # timeout reenvía TERM a su grupo y corta los procesos que sigan vivos.
    kill -TERM "$pid" 2>/dev/null || :
  done < <(jobs -p)
  wait
  rm -rf -- "$resultados"
}
trap limpiar EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

lanzar() {   # $1 nombre; el resto, la orden
  local plazo="${PLAZO_TEST:-300}"
  case "$1" in *-real.test.py|*-reales.test.py) plazo="${PLAZO_TEST:-900}" ;; esac
  [[ "$1" != *'(Rust)' ]] || plazo="${PLAZO_TEST:-1200}"

  timeout -k 5 "$plazo" "${@:2}" >"$resultados/$lanzados" 2>&1 </dev/null &
  pids[lanzados]=$!
  nombres[lanzados]="$1"
  plazos[lanzados]="$plazo"
  lanzados=$((lanzados + 1))
}

recoger() {
  local id="$recogidos" codigo=0
  wait "${pids[id]}" || codigo=$?
  unset 'pids[id]'

  if (( codigo == 0 )); then
    printf 'OK       %s\n' "${nombres[id]}"
    bien=$((bien + 1))
  else
    printf 'FALLO    %s\n' "${nombres[id]}"
    tail -n 40 -- "$resultados/$id" | sed 's/^/         /'
    if (( codigo == 124 || codigo == 137 )); then
      printf '         No ha terminado en %s s: se ha cortado.\n' "${plazos[id]}"
    fi
    mal=$((mal + 1))
  fi
  recogidos=$((recogidos + 1))
}

esperar_pendientes() {
  while (( recogidos < lanzados )); do recoger; done
}

probar() {
  lanzar "$@"
  recoger
}
omitir() { printf 'OMITIDO  %s (%s)\n' "$1" "$2"; omitidos=$((omitidos + 1)); }

# Node ejecuta TypeScript sin compilar desde la 22.18.
ts=0
[[ "$(node -p '!!process.features.typescript' 2>/dev/null)" == true ]] && ts=1

while IFS= read -r t; do
  [[ "$t" == *"$filtro"* ]] || continue

  # Solo la lógica de AGS, cuya suite no necesita el escritorio real.
  if [[ "$t" == tests/ags/*.test.ts ]] && (( ts )); then
    lanzar "$t" node --test "$t"
    if (( lanzados - recogidos >= trabajos )); then recoger; fi
    continue
  fi

  # Conserva el orden y el acceso exclusivo al entorno para el resto.
  esperar_pendientes
  case "$t" in
    *.ts) if (( ts )); then probar "$t" node --test "$t"; else omitir "$t" "hace falta node 22.18 o posterior"; fi ;;
    *.py) if command -v python3 >/dev/null; then probar "$t" python3 -B "$t"; else omitir "$t" "falta python3"; fi ;;
    *.sh) probar "$t" bash "$t" ;;
    *.lua) if command -v lua >/dev/null; then probar "$t" lua "$t"; else omitir "$t" "falta lua"; fi ;;
  esac
done < <(find tests -type f \( -name '*.test.ts' -o -name '*.test.py' -o -name '*.test.sh' -o -name '*.test.lua' \) | sort)
esperar_pendientes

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
