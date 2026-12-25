#!/usr/bin/env bash
# Plantillas de sudoers: las acepta el sudo instalado y solo conceden helpers propios.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
utilidades sed grep
command -v visudo >/dev/null || { echo "sin visudo: nada que comprobar"; exit 0; }
utilidades visudo
for f in "$RAIZ"/system/*/sudoers-gigishell-*; do
    n=${f##*/}
    sed 's/__GIGISHELL_USER__/alguien/g' "$f" > "$T/regla"
    aislado visudo -cf "$T/regla" >/dev/null 2>&1 || fallo "$n: visudo la rechaza (no se instalaría)"
    reglas=$(grep -v '^#' "$f")
    igual "$n: un solo destinatario y solo NOPASSWD sobre su alias" 1 \
        "$(grep -Ec '^__GIGISHELL_USER__ ALL=\(root\) NOPASSWD: GIGISHELL_[A-Z_]+$' <<< "$reglas")"
    no_contiene "$n: nada fuera de /usr/local/bin/gigishell-*" '(^|[=,] *)/(usr/)?s?bin/|/home/' "$reglas"
done
fin
