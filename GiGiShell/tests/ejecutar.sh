#!/usr/bin/env bash
# Pasa los tests del shell y resume qué funciona. No instala ni cambia nada.
#
#   tests/ejecutar.sh             todos: los de esta carpeta (TypeScript, Python, Bash y Lua) y el
#                                 `cargo test` de cada binario de tests/binarios.txt (compila)
#   tests/ejecutar.sh antivirus   solo los que lleven ese texto en la ruta (da igual mayúsculas o minúsculas)
#   tests/ejecutar.sh --solo-binarios   solo los de los binarios
#   tests/ejecutar.sh --sin-binarios    todo menos los de los binarios
#   tests/ejecutar.sh --sin-jaulas   omite las pruebas que usan jaulas de escritorio
#   tests/ejecutar.sh --jaulas-en-paralelo   ejecuta hasta siete jaulas de escritorio a la vez
# Si se combinan ambas opciones de jaulas, prevalece --sin-jaulas.
#
# Las pruebas TypeScript de lógica en tests/ags se ejecutan en paralelo. TRABAJOS_TEST=1
# recupera la ejecución secuencial. Por defecto se usa una plaza por CPU disponible,
# hasta 16. JAULAS_TEST permite ajustar el límite de jaulas porque comparten la GPU.
# Con al menos cuatro plazas, Barra y Ajustes reparten sus casos entre varias jaulas.
# El número de jaulas también queda limitado por TRABAJOS_TEST. Requiere Bash 5.1 o posterior.
#
# Sale con 1 si falla alguno. Lo que no se puede ejecutar aquí (falta node, cargo…) sale como
# OMITIDO, que no es un fallo pero tampoco una comprobación.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

solo_binarios=0 sin_binarios=0 jaulas=0 sin_jaulas=0 filtro=""
for a in "$@"; do
  case "$a" in
    --solo-binarios) solo_binarios=1 ;;
    --sin-binarios) sin_binarios=1 ;;
    --sin-jaulas) sin_jaulas=1 ;;
    --jaulas-en-paralelo) jaulas=1 ;;
    -h|--help) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0"; exit 0 ;;
    -*) echo "Opción desconocida: $a (usa --help)" >&2; exit 2 ;;
    *) filtro="$a" ;;
  esac
done
if (( solo_binarios && sin_binarios )); then
  echo "--solo-binarios y --sin-binarios se contradicen." >&2
  exit 2
fi
filtro="${filtro,,}"

trabajos="${TRABAJOS_TEST:-}"
if [[ -z "$trabajos" ]]; then
  trabajos="$(nproc 2>/dev/null || printf '1\n')"
  if (( trabajos > 16 )); then trabajos=16; fi
fi
if ! [[ "$trabajos" =~ ^[1-9][0-9]*$ ]]; then
  echo "TRABAJOS_TEST debe ser un entero positivo." >&2
  exit 2
fi

# En una jaula existente, los tests reutilizan su sesión y dejan de estar aislados.
if (( sin_jaulas || trabajos == 1 )) || [[ -n "${GIGI_JAULA:-}" ]]; then jaulas=0; fi
if (( jaulas && (BASH_VERSINFO[0] < 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] < 1)) )); then
  echo "--jaulas-en-paralelo necesita Bash 5.1 o posterior." >&2
  exit 2
fi
if (( jaulas )); then
  trabajos_jaulas="${JAULAS_TEST:-7}"
  if ! [[ "$trabajos_jaulas" =~ ^[1-9][0-9]*$ ]]; then
    echo "JAULAS_TEST debe ser un entero positivo." >&2
    exit 2
  fi
  if (( trabajos_jaulas > trabajos )); then trabajos_jaulas="$trabajos"; fi
fi

bien=0 mal=0 omitidos=0
lanzados=0 recogidos=0
declare -a pids=() nombres=() plazos=() inicios=() cola_jaulas=() grupos_jaulas=()
# Las suites más lentas arrancan primero para reducir la espera al final.
declare -A orden_jaulas=(
  [tests/contratos/barra-real.test.py]="0 4"
  [tests/contratos/ajustes-real.test.py]="1 5 6"
  [tests/contratos/barra-pantalla-real.test.py]=2
  [tests/contratos/orion-real.test.py]=3
  [tests/contratos/barra-dispositivos-real.test.py]=7
  [tests/contratos/atajos-reales.test.py]=8
  [tests/contratos/transicion-real.test.py]=9
)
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
  case "$1" in *-real.test.py*|*-reales.test.py*) plazo="${PLAZO_TEST:-900}" ;; esac
  [[ "$1" != *'(Rust)' ]] || plazo="${PLAZO_TEST:-1200}"

  timeout -k 5 "$plazo" "${@:2}" >"$resultados/$lanzados" 2>&1 </dev/null &
  pids[lanzados]=$!
  nombres[lanzados]="$1"
  plazos[lanzados]="$plazo"
  inicios[lanzados]=$SECONDS
  lanzados=$((lanzados + 1))
}

# Deja en `ejecutadas` y `saltadas` lo que dice el resumen de unittest o de node --test. Con `ejecutadas=0`
# no se comprobó nada, aunque el proceso saliera bien.
contar_pruebas() {
  local salida="$1" total linea
  ejecutadas=1 saltadas=0
  motivo_omision="se saltó todas sus pruebas"
  case "$2" in
    *.test.py*)
      # Las jaulas pueden salir 0 antes de unittest cuando falta su entorno. No llegaron a probar nada.
      if IFS= read -r linea < "$salida" && [[ "$linea" == "SALTADO: "* ]]; then
        ejecutadas=0
        motivo_omision="${linea#SALTADO: }"
        return
      fi
      total="$(sed -n 's/^Ran \([0-9]*\) tests\{0,1\} in .*/\1/p' "$salida" | tail -n 1)"
      saltadas="$(sed -n 's/^OK (.*skipped=\([0-9]*\).*/\1/p' "$salida" | tail -n 1)"
      if [[ "$total" == 0 ]]; then
        ejecutadas=0
        motivo_omision="unittest no ejecutó ninguna prueba"
        return
      fi
      # Una clase omitida entera suma un salto y ninguna prueba: el punto de una que pasó desempata.
      if (( ${saltadas:-0} > 0 && saltadas >= ${total:-0} )) \
          && [[ -z "$(sed -n '/^[sx.]*\.[sx.]*$/p' "$salida")" ]]; then ejecutadas=0; fi ;;
    *.test.ts)
      total="$(sed -n 's/^[^ ]* tests \([0-9]*\)$/\1/p' "$salida" | tail -n 1)"
      saltadas="$(sed -n 's/^[^ ]* skipped \([0-9]*\)$/\1/p' "$salida" | tail -n 1)"
      if (( ${saltadas:-0} > 0 && saltadas == ${total:-0} )); then ejecutadas=0; fi ;;
  esac
  saltadas="${saltadas:-0}"
}

informar() {
  local id="$1" codigo="$2" ejecutadas saltadas detalle=""
  unset 'pids[id]'

  if (( codigo == 0 )); then
    contar_pruebas "$resultados/$id" "${nombres[id]}"
    if (( ejecutadas )); then
      if (( saltadas )); then detalle=", saltadas: $saltadas"; fi
      printf 'OK       %s (%d s%s)\n' "${nombres[id]}" "$(( SECONDS - inicios[id] ))" "$detalle"
      bien=$((bien + 1))
    else
      omitir "${nombres[id]}" "$motivo_omision"
    fi
  else
    printf 'FALLO    %s (%d s)\n' "${nombres[id]}" "$(( SECONDS - inicios[id] ))"
    tail -n 40 -- "$resultados/$id" | sed 's/^/         /'
    if (( codigo == 124 || codigo == 137 )); then
      printf '         No ha terminado en %s s: se ha cortado.\n' "${plazos[id]}"
    fi
    mal=$((mal + 1))
  fi
  recogidos=$((recogidos + 1))
}

recoger() {
  local id="$1" codigo=0
  wait "${pids[id]}" || codigo=$?
  informar "$id" "$codigo"
}

recoger_cualquiera() {
  local pid id codigo=0 activos
  local -a ids=("${!pids[@]}")
  if (( ${#ids[@]} == 1 || BASH_VERSINFO[0] < 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] < 1) )); then
    recoger "${ids[0]}"
    return
  fi
  # wait -n solo espera procesos que siguen activos. Recoge antes los que ya salieron.
  activos=$'\n'"$(jobs -pr)"$'\n'
  for id in "${ids[@]}"; do
    if [[ "$activos" != *$'\n'"${pids[id]}"$'\n'* ]]; then
      recoger "$id"
      return
    fi
  done
  wait -n -p pid "${pids[@]}" 2>/dev/null || codigo=$?
  if [[ -z "${pid:-}" ]]; then
    # Terminaron entre la consulta y wait -n. Bash aún guarda el estado.
    recoger "${ids[0]}"
    return
  fi
  for id in "${ids[@]}"; do
    if [[ "${pids[id]}" == "$pid" ]]; then
      informar "$id" "$codigo"
      return
    fi
  done
}

esperar_pendientes() {
  while (( recogidos < lanzados )); do recoger_cualquiera; done
}

probar() {
  lanzar "$@"
  recoger "$(( lanzados - 1 ))"
}
omitir() { printf 'OMITIDO  %s (%s)\n' "$1" "$2"; omitidos=$((omitidos + 1)); }

# Node ejecuta TypeScript sin compilar desde la 22.18.
ts=0
[[ "$(node -p '!!process.features.typescript' 2>/dev/null)" == true ]] && ts=1

while IFS= read -r t; do
  [[ "${t,,}" == *"$filtro"* ]] || continue

  if [[ -n "${orden_jaulas[$t]:-}" ]]; then
    if (( sin_jaulas )); then
      esperar_pendientes
      omitir "$t" "--sin-jaulas"
      continue
    fi
    # Cada jaula tiene su propio /dev y espacio de montajes, también la de dispositivos.
    if (( jaulas )) && command -v python3 >/dev/null; then
      read -r -a posiciones <<< "${orden_jaulas[$t]}"
      if (( trabajos_jaulas < 4 )); then posiciones=("${posiciones[0]}"); fi
      for i in "${!posiciones[@]}"; do
        orden="${posiciones[i]}"
        cola_jaulas[orden]="$t"
        if (( ${#posiciones[@]} > 1 )); then grupos_jaulas[orden]=$(( i + 1 )); fi
      done
      continue
    fi
  fi

  # Solo la lógica de AGS, cuya suite no necesita el escritorio real.
  if [[ "$t" == tests/ags/*.test.ts ]] && (( ts )); then
    lanzar "$t" node --test "$t"
    if (( lanzados - recogidos >= trabajos )); then recoger_cualquiera; fi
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
done < <((( solo_binarios )) || find tests -type f \( -name '*.test.ts' -o -name '*.test.py' -o -name '*.test.sh' -o -name '*.test.lua' \) | sort)
esperar_pendientes

# Las jaulas son la única carga activa durante esta fase.
lanzar_jaula() {
  local nombre="$1" fichero="$2"
  lanzar "$nombre" python3 -B "$fichero" "${@:3}"
  if (( lanzados - recogidos >= trabajos_jaulas )); then recoger_cualquiera; fi
}

if (( ${#cola_jaulas[@]} )); then
  printf '\nJaulas de escritorio (hasta %d a la vez)\n' "$trabajos_jaulas"
  for orden in "${!cola_jaulas[@]}"; do
    t="${cola_jaulas[orden]}"
    grupo="${grupos_jaulas[orden]:-}"
    if [[ -n "$grupo" ]]; then
      lanzar_jaula "$t (grupo $grupo)" "$t" "--grupo-$grupo"
    else
      lanzar_jaula "$t" "$t"
    fi
  done
  esperar_pendientes
fi

if (( ! sin_binarios )); then
  [[ -d "$HOME/.cargo/bin" ]] && PATH="$HOME/.cargo/bin:$PATH"
  while IFS= read -r crate; do
    [[ -z "$crate" || "$crate" == \#* ]] && continue
    [[ "${crate,,}" == *"$filtro"* ]] || continue
    # Desde su carpeta: ahí está el .cargo/config.toml que compila fuera del repo.
    if command -v cargo >/dev/null; then probar "$crate (Rust)" env -C "$crate" cargo test --quiet --locked; else omitir "$crate (Rust)" "falta cargo"; fi
  done < tests/binarios.txt
fi

printf '\n%d bien, %d con fallos, %d omitidos. Tiempo total: %d min %02d s.\n' \
  "$bien" "$mal" "$omitidos" "$(( SECONDS / 60 ))" "$(( SECONDS % 60 ))"
if (( bien + mal + omitidos == 0 )); then echo "Ningún test coincide con «$filtro»." >&2; exit 2; fi
(( mal == 0 ))
