#!/usr/bin/env bash
# link.sh: enlaza sin destruir nada (ni lo del usuario ni el origen en el repo) y migra una vez.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades readlink date dirname basename mkdir mv ln rm rmdir cmp grep find sort xargs cat cp
falso git 'exit 1'
ARBOL=$T/arbol ETC=$T/etc/xdg
copiar link.sh '/etc/xdg/$nombre' "$ETC/\$nombre"
montar() {
    rm -rf "${CASA:?}" "${ARBOL:?}" "${T:?}/etc"
    mkdir -p "$CASA" "$ARBOL"/{ags/config,hypr,inicializador,rofi,menus,qt6ct,hyprpolkitagent,mime/packages}
    local f
    for f in rofi/config.rasi rofi/emoji-grid.rasi menus/applications.menu qt6ct/qt6ct.conf \
        hyprpolkitagent/hyprpolkitagent.conf mime/packages/text-x-xresources.xml \
        mime/packages/text-x-codigo.xml kdeglobals mimeapps.list ags/config/app_icons.json; do
        echo "repo $f" > "$ARBOL/$f"
    done
}
correr() { SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS="${DIFERIDAS-1}" "$COPIA" "$@" 2>&1); rc=$?; }
apunta() { readlink -f "$CASA/.config/$1"; }
foto() { find "$CASA" "$ARBOL" -printf '%p %y %l\n' | sort; }

montar
antes=$(foto)
correr --check
igual "--check sin instalar: falla" 1 "$rc"
igual "--check no escribe nada" "$antes" "$(foto)"
correr
igual "instalación limpia" 0 "$rc"
igual "enlaza directorios y archivos" "$ARBOL/ags $ARBOL/rofi/config.rasi" "$(apunta ags) $(apunta rofi/config.rasi)"
correr --check
igual "después --check en verde" 0 "$rc"
DIFERIDAS=0 correr
igual "sin diferir, una base de /etc/xdg ausente se denuncia" 1 "$rc"
contiene "con la orden para instalarla" "sudo install -Dm644 $ARBOL/kdeglobals" "$SALIDA"

# Lo del usuario no se pisa sin --force, y con él se respalda con su ruta.
montar
mkdir -p "$CASA/.config/hypr"; echo mio > "$CASA/.config/hypr/hyprland.conf"
ln -s /nada/roto "$CASA/.config/inicializador"
mkdir -p "$CASA/.config/qt6ct"; echo mio > "$CASA/.config/qt6ct/qt6ct.conf"
correr
igual "directorio real: avisa y falla" 1 "$rc"
igual "y lo deja" "mio mio" "$(cat "$CASA/.config/hypr/hyprland.conf" "$CASA/.config/qt6ct/qt6ct.conf" | xargs)"
rm "$CASA/.config/inicializador"; ln -s /nada/roto "$CASA/.config/inicializador"
correr --force
igual "--force" 0 "$rc"
copia=$(echo "$CASA"/.gigishell-backup-*)
igual "respalda archivo, carpeta y enlace roto" "mio mio /nada/roto" \
    "$(cat "$copia/.config/hypr/hyprland.conf" "$copia/.config/qt6ct/qt6ct.conf" | xargs) $(readlink "$copia/.config/inicializador")"
igual "y enlaza" "$ARBOL/hypr" "$(apunta hypr)"

montar
mkdir -p "$CASA/.config/qt6ct" "$T/copia/.config/qt6ct"
echo mio > "$CASA/.config/qt6ct/qt6ct.conf"; echo anterior > "$T/copia/.config/qt6ct/qt6ct.conf"
SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 LINK_BACKUP="$T/copia" "$COPIA" --force 2>&1); rc=$?
igual "respaldo ya ocupado: no sobrescribe ni enlaza" "1 anterior mio" \
    "$rc $(cat "$T/copia/.config/qt6ct/qt6ct.conf" "$CASA/.config/qt6ct/qt6ct.conf" | xargs)"

# Un enlace de directorio heredado hace que el destino caiga dentro del repo.
montar
mkdir -p "$CASA/.config"; ln -s "$ARBOL/rofi" "$CASA/.config/rofi"
correr --force
igual "enlace heredado" 0 "$rc"
igual "el origen sigue siendo un archivo del repo" "repo rofi/config.rasi" "$(cat "$ARBOL/rofi/config.rasi")"
[[ ! -L "$ARBOL/rofi/config.rasi" && ! -L "$CASA/.config/rofi" ]] || fallo "origen real y carpeta real"
montar
mkdir -p "$CASA"; ln -s "$ARBOL" "$CASA/.config"
correr --force
igual "~/.config apuntando al repo: aborta" 1 "$rc"
igual "sin tocar el origen" "repo rofi/config.rasi" "$(cat "$ARBOL/rofi/config.rasi")"
[[ ! -L "$ARBOL/ags" && -f "$ARBOL/ags/config/app_icons.json" ]] || fallo "ags intacto en el repo"

# Migraciones.
montar
echo '{}' > "$ARBOL/ags/config/preferences.json"
mkdir -p "$ARBOL/cache/power-save" "$CASA/.cache/gigios" "$CASA/.local/share/gigios"
echo dato > "$ARBOL/cache/power-save/config.json"; echo cara > "$CASA/.cache/gigios/face.png"
correr
igual "migra" 0 "$rc"
igual "ajustes del usuario fuera del repo, datos del shell dentro" "si no si" \
    "$([[ -f $CASA/.config/gigishell/preferences.json ]] && echo si || echo no) $([[ -e $ARBOL/ags/config/preferences.json ]] && echo si || echo no) $([[ -f $ARBOL/ags/config/app_icons.json ]] && echo si || echo no)"
igual "power-save fuera del repo" dato "$(cat "$CASA/.config/power-save/config.json")"
igual "gigios -> gigishell, con la foto" "cara gigishell" \
    "$(cat "$CASA/.local/share/gigishell/face.png") $(readlink "$CASA/.local/share/gigios")"

montar
mkdir -p "$CASA/.config/ags/config"; echo mio > "$CASA/.config/ags/config/ajustes.json"
correr
igual "un AGS propio del usuario no se toca sin --force" "1 mio" "$rc $(cat "$CASA/.config/ags/config/ajustes.json")"

# XDG personalizado: migra lo antiguo y respeta el dato que ya existe en XDG.
montar
mkdir -p "$CASA/.config/gigishell" "$CASA/.local/share/orion" "$T/xdg/gigishell"
echo antes > "$CASA/.config/gigishell/calendario.json"
echo antes > "$CASA/.config/gigishell/preferences.json"
echo actual > "$T/xdg/gigishell/preferences.json"
echo favoritos > "$CASA/.local/share/orion/favorites.json"
SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 \
    XDG_CONFIG_HOME="$T/xdg" XDG_DATA_HOME="$T/datos" "$COPIA" 2>&1); rc=$?
igual "instalación con XDG propio" 0 "$rc"
igual "recupera calendario y favoritos conservando las preferencias XDG" "antes favoritos actual" \
    "$(cat "$T/xdg/gigishell/calendario.json" "$T/datos/orion/favorites.json" "$T/xdg/gigishell/preferences.json" | xargs)"
igual "conserva el calendario anterior" antes "$(cat "$CASA/.config/gigishell/calendario.json")"

# Las bases de /etc/xdg: el enlace viejo solo se retira con la base ya instalada.
montar
mkdir -p "$CASA/.config"; ln -s "$ARBOL/kdeglobals" "$CASA/.config/kdeglobals"
correr
[[ -L "$CASA/.config/kdeglobals" ]] || fallo "sin base instalada se conserva el enlace"
mkdir -p "$ETC"; cp_() { echo "$(< "$1")" > "$2"; }
cp_ "$ARBOL/kdeglobals" "$ETC/kdeglobals"; cp_ "$ARBOL/mimeapps.list" "$ETC/mimeapps.list"
DIFERIDAS=0 correr
igual "con la base: retira el enlace" "0 no" "$rc $([[ -e $CASA/.config/kdeglobals ]] && echo si || echo no)"

# Todo lo versionado en ags/config se queda en el repo: un dato nuevo sin apuntar se iría a $HOME.
eval "$(grep -m1 '^KEEP_IN_REPO=' "$RAIZ/bin/link.sh")"
for f in "$RAIZ"/ags/config/*; do
    [[ " ${KEEP_IN_REPO[*]} " == *" $(basename "$f") "* ]] || fallo "falta en KEEP_IN_REPO: $(basename "$f")"
done
fin
