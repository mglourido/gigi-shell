#!/usr/bin/env bash
# configurar-dolphin.sh: qué fija del perfil de Dolphin, sin tocar el resto, y cómo lo comprueba.
# kreadconfig6/kwriteconfig6 son falsos sobre un fichero «grupo|clave|valor».
set -u
RAIZ=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
SCRIPT=$RAIZ/bin/configurar-dolphin.sh
T=$(mktemp -d) || exit 1
trap 'rm -rf "${T:?}"' EXIT
mkdir -p "$T/bin" "$T/casa"
FALLOS=0
igual() { [[ $2 == "$3" ]] || { echo "FALLO: $1 — esperaba «$2», salió «$3»"; FALLOS=1; }; }
BASH_REAL=$(command -v bash)
for u in grep cat mv; do ln -s "$(type -P "$u")" "$T/bin/$u"; done
BD=$T/dolphin.bd
cat > "$T/bin/kwriteconfig6" <<FALSO
#!$BASH_REAL
while (( \$# )); do case \$1 in
    --file) f=\$2; shift 2 ;; --group) g=\$2; shift 2 ;; --key) k=\$2; shift 2 ;; *) v=\$1; shift ;;
esac; done
[[ \$f == dolphinrc ]] || exit 9
grep -v "^\$g|\$k|" '$BD' > '$BD.n'; echo "\$g|\$k|\$v" >> '$BD.n'; mv '$BD.n' '$BD'
FALSO
cat > "$T/bin/kreadconfig6" <<FALSO
#!$BASH_REAL
while (( \$# )); do case \$1 in
    --group) g=\$2; shift 2 ;; --key) k=\$2; shift 2 ;; *) shift ;;
esac; done
while IFS='|' read -r gg kk vv; do [[ \$gg == "\$g" && \$kk == "\$k" ]] && echo "\$vv"; done < '$BD'
FALSO
chmod +x "$T/bin/kwriteconfig6" "$T/bin/kreadconfig6"
correr() { env -i HOME="$T/casa" PATH="$T/bin" "$BASH_REAL" "$SCRIPT" "$@" >"$T/out" 2>&1; rc=$?; }
valor() { local l; l=$(grep "^$1|$2|" "$BD"); echo "${l#*|*|}"; }

echo 'MainWindow|MenuBar|Disabled' > "$BD"
correr --check
igual "sin aplicar, --check falla" 1 "$rc"
igual "--check no escribe nada" 'MainWindow|MenuBar|Disabled' "$(cat "$BD")"

correr
igual "aplicar" 0 "$rc"
igual "miniaturas de vídeo, imagen y documentos" \
    ffmpegthumbs,gsthumbnail,imagethumbnail,jpegthumbnail,opendocumentthumbnail,svgthumbnail \
    "$(valor PreviewSettings Plugins)"
igual "recuerda las pestañas" true "$(valor General RememberOpenedTabs)"
igual "sin tooltips" false "$(valor General ShowToolTips)"
igual "los comprimidos no se abren como carpetas" false "$(valor General BrowseThroughArchives)"
igual "sin vista dinámica" false "$(valor General DynamicView)"
igual "lo demás del usuario no se toca" Disabled "$(valor MainWindow MenuBar)"

correr --check
igual "aplicado, --check pasa" 0 "$rc"
cp_bd=$(cat "$BD"); correr
igual "repetir no cambia nada" "$cp_bd" "$(cat "$BD")"

kw() { env -i PATH="$T/bin" "$T/bin/kwriteconfig6" --file dolphinrc --group General --key "$1" "$2"; }
kw ShowToolTips true
correr --check
igual "una sola clave distinta ya no está al día" 1 "$rc"

correr --otra
igual "opción desconocida" 2 "$rc"
rm "$T/bin/kreadconfig6"
correr
igual "sin KConfig falla y lo dice" 1 "$rc"
grep -q kreadconfig6 "$T/out" || igual "nombra lo que falta" kreadconfig6 "$(cat "$T/out")"

(( FALLOS )) || echo "configurar-dolphin: bien"
exit "$FALLOS"
