#!/usr/bin/env bash
# Pruebas de scan-file.sh: bash tests/hypr/scripts/scan-file.test.sh
# Contrato: «Sin amenazas» solo si de verdad se ha analizado entero. ClamAV y eventd son falsos.
source "$(dirname "$(readlink -f "$0")")/_aislado.sh"
utilidades bash realpath basename head wc grep
# Como el de verdad: cualquier argumento con «-» delante es una opción desconocida y no sale nada.
falso notify-send "
for a in \"\$@\"; do
    case \$a in -a|-h|-u|-t|-A|--wait|[!-]*|'') ;; *) echo \"Unknown option \$a\" >&2; exit 1 ;; esac
done
echo \"notify-send \$*\" >> '$REG'"
falso nice 'shift 2; exec "$@"'
falso ionice 'shift 2; exec "$@"'
falso clamscan "echo clamscan >> '$REG'; [[ -f '$T/salida' ]] && printf '%s\n' \"\$(< '$T/salida')\"; exit \$(< '$T/codigo')"
ESCANEO=$GUIONES/scan-file.sh
mkdir -p "$T/d/carpeta"; : > "$T/d/fichero.bin"; : > "$T/d/-oculto.exe"

analizar() {   # $1 = salida de clamscan, $2 = código, $3 = ruta
    printf '%s' "$1" > "$T/salida"; echo "$2" > "$T/codigo"
    limpiar_registro
    aislado "$ESCANEO" "${3:-$T/d/fichero.bin}"
}
final() { local e; e=$(eventos); echo "${e#analisis.analizando }"; }

analizar '' 0;                                              igual limpio analisis.limpio "$(final)"
analizar '/x/a: Eicar-Test-Signature FOUND' 1;              igual amenaza analisis.malware "$(final)"
analizar '/x/a: Heuristics.Encrypted.Zip FOUND' 1;          igual "con contraseña" analisis.sin-analizar "$(final)"
analizar '/x/a: Heuristics.Limits.Exceeded.MaxFileSize FOUND' 2; igual "demasiado grande" analisis.sin-analizar "$(final)"
analizar '' 2;                                              igual "sin firmas" analisis.sin-firmas "$(final)"
analizar '' 137;                                            igual "clamscan muerto" analisis.sin-firmas "$(final)"

# Un archivo cuyo nombre empieza por «-» no puede dejar el aviso de malware sin salir.
analizar '/x/a: Eicar-Test-Signature FOUND' 1 "$T/d/-oculto.exe"
igual "nombre que empieza por guion" analisis.malware "$(final)"

# Si eventd lo encola, no se analiza dos veces.
mkdir -p "$CASA/.local/bin"
printf '#!%s\necho "eventd $*" >> %q\n' "$BASH_REAL" "$REG" > "$CASA/.local/bin/gigishell-eventd"
chmod +x "$CASA/.local/bin/gigishell-eventd"
analizar '' 0 "$T/d/carpeta"
igual "lo encola eventd" "eventd --pedir analizar $T/d/carpeta" "$(registro)"
printf '#!%s\nexit 3\n' "$BASH_REAL" > "$CASA/.local/bin/gigishell-eventd"
analizar '' 0; igual "eventd sin monitor: se analiza aquí" analisis.limpio "$(final)"
for rc in 101 127 132; do
    printf '#!%s\nexit %s\n' "$BASH_REAL" "$rc" > "$CASA/.local/bin/gigishell-eventd"
    analizar '' 0; igual "eventd roto ($rc): se analiza aquí" analisis.limpio "$(final)"
done
printf '#!%s\necho "motivo de prueba" >&2; exit 1\n' "$BASH_REAL" > "$CASA/.local/bin/gigishell-eventd"
analizar '' 0
igual "si eventd rechaza la petición avisa" analisis.sin-analizar "$(eventos)"
contiene "y dice el motivo" 'motivo de prueba' "$(registro)"
no_contiene "y no lanza un análisis local" '^clamscan' "$(registro)"
printf '#!%s\nexit 3\n' "$BASH_REAL" > "$CASA/.local/bin/gigishell-eventd"

analizar '' 0 "$T/d/no-existe"; igual "ruta inexistente" analisis.sin-archivo "$(eventos)"
rm "$LIB/clamav.sh"
analizar '' 0; igual "sin lib/clamav.sh no hay veredicto" analisis.sin-analizar "$(eventos)"
no_contiene "ni se llama a clamscan" '^clamscan' "$(registro)"
ln -s "$GUIONES/lib/clamav.sh" "$LIB/clamav.sh"
rm "$BIN/clamscan"
analizar_sin() { limpiar_registro; aislado "$ESCANEO" "$T/d/fichero.bin"; }
analizar_sin; igual "sin ClamAV" analisis.sin-clamav "$(eventos)"
fin
