#!/usr/bin/env bash
# La lista de la que tira ejecutar.sh: un crate con tests que falte en ella no se probaría, sin aviso.
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

listados="$(grep -Ev '^(#|$)' tests/binarios.txt | sort)"
con_tests="$(for c in */Cargo.toml; do
  c="${c%/*}"
  grep -rqF '#[test]' "$c/src" "$c/tests" 2>/dev/null && echo "$c"
done | sort)"

if [[ -z "$con_tests" || "$listados" != "$con_tests" ]]; then
  echo "tests/binarios.txt no coincide con los crates que tienen tests (< lista, > repo):"
  diff <(echo "$listados") <(echo "$con_tests")
  exit 1
fi
