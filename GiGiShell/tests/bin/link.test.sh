#!/usr/bin/env bash
# link.sh: enlaza sin destruir nada (ni lo del usuario ni el origen en el repo) y usa las rutas XDG activas.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades readlink date dirname basename mkdir mv ln rm rmdir cmp grep find sort xargs cat cp mktemp
falso git 'exit 1'
ARBOL=$T/arbol ETC=$T/etc/xdg
copiar link.sh
montar() {
    rm -rf "${CASA:?}" "${ARBOL:?}" "${T:?}/etc"
    mkdir -p "$CASA" "$ARBOL"/{bin,ags/config,hypr,inicializador,rofi,menus,qt6ct,hyprpolkitagent,mime/packages}
    sed "s|/etc/xdg|$ETC|" "$RAIZ/bin/config-xdg.sh" > "$ARBOL/bin/config-xdg.sh"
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
igual "un ancestro enlazado al repo bloquea el destino" 1 "$rc"
igual "el origen sigue siendo un archivo del repo" "repo rofi/config.rasi" "$(cat "$ARBOL/rofi/config.rasi")"
[[ ! -L "$ARBOL/rofi/config.rasi" && -L "$CASA/.config/rofi" ]] || fallo "el origen y el enlace del usuario quedan intactos"
montar
mkdir -p "$CASA"; ln -s "$ARBOL" "$CASA/.config"
correr --force
igual "~/.config apuntando al repo: aborta" 1 "$rc"
igual "sin tocar el origen" "repo rofi/config.rasi" "$(cat "$ARBOL/rofi/config.rasi")"
[[ ! -L "$ARBOL/ags" && -f "$ARBOL/ags/config/app_icons.json" ]] || fallo "ags intacto en el repo"

montar
mkdir -p "$CASA/.config/ags/config"; echo mio > "$CASA/.config/ags/config/ajustes.json"
correr
igual "un AGS propio del usuario no se toca sin --force" "1 mio" "$rc $(cat "$CASA/.config/ags/config/ajustes.json")"

# XDG personalizado: instala en las rutas activas y respeta el dato que ya existe allí.
montar
mkdir -p "$CASA/.config/gigishell" "$CASA/.local/share/orion" "$T/xdg/gigishell"
echo antes > "$CASA/.config/gigishell/calendario.json"
echo antes > "$CASA/.config/gigishell/preferences.json"
echo actual > "$T/xdg/gigishell/preferences.json"
echo favoritos > "$CASA/.local/share/orion/favorites.json"
mkdir -p "$CASA/.local/share/gigishell"; echo cara > "$CASA/.local/share/gigishell/face.png"
SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 \
    XDG_CONFIG_HOME="$T/xdg" XDG_DATA_HOME="$T/datos" "$COPIA" 2>&1); rc=$?
igual "instalación con XDG propio" 0 "$rc"
for dir in ags hypr inicializador; do
    igual "enlaza $dir desde XDG_CONFIG_HOME" "$ARBOL/$dir" "$(readlink -f "$T/xdg/$dir")"
    [[ ! -e "$CASA/.config/$dir" ]] || fallo "el enlace de $dir quedó en la raíz antigua"
done
igual "conserva las preferencias activas" actual "$(cat "$T/xdg/gigishell/preferences.json")"
[[ -d "$T/xdg/power-save" && -d "$T/datos/orion" ]] || fallo "faltan los directorios de datos activos"
igual "enlaza las apps y los tipos MIME donde los buscan" "$ARBOL/rofi/emoji-grid.rasi $ARBOL/qt6ct/qt6ct.conf $ARBOL/mime/packages/text-x-codigo.xml" \
    "$(readlink -f "$T/xdg/rofi/emoji-grid.rasi" "$T/xdg/qt6ct/qt6ct.conf" "$T/datos/mime/packages/text-x-codigo.xml" | xargs)"
[[ ! -e "$CASA/.config/rofi" && ! -e "$CASA/.local/share/mime" ]] || fallo "quedan enlaces de apps en la raíz antigua"
[[ ! -e "$T/xdg/gigishell/calendario.json" && ! -e "$T/datos/orion/favorites.json" && ! -e "$T/datos/gigishell/face.png" ]] \
    || fallo "se copiaron datos de fuera de las rutas activas"
igual "los datos fuera de XDG se conservan en su sitio" "antes favoritos cara" \
    "$(cat "$CASA/.config/gigishell/calendario.json" "$CASA/.local/share/orion/favorites.json" "$CASA/.local/share/gigishell/face.png" | xargs)"

mkdir -p "$ETC"
cp "$ARBOL/kdeglobals" "$ETC/kdeglobals"; cp "$ARBOL/mimeapps.list" "$ETC/mimeapps.list"

# El administrador puede editar la base estándar sin perderla en otro enlace.
echo base-editada > "$ETC/kdeglobals"
correr
igual "una base estándar personalizada se conserva" "0 base-editada" "$rc $(cat "$ETC/kdeglobals")"

# La primera base global visible gana, incluso fuera de /etc/xdg.
montar
mkdir -p "$T/global uno" "$T/global dos" "$T/personal"
echo global-uno > "$T/global uno/kdeglobals"
echo global-dos > "$T/global dos/kdeglobals"
echo mime-global > "$T/global dos/mimeapps.list"
echo preferencia > "$T/personal/mimeapps.list"
SALIDA=$(aislado GIGISHELL="$ARBOL" XDG_CONFIG_HOME="$T/personal" \
    XDG_CONFIG_DIRS="relativo::$T/global uno:$T/global dos" "$COPIA" 2>&1); rc=$?
igual "acepta bases globales fuera de /etc/xdg" 0 "$rc"
contiene "primera base de KDE" "OK +$T/global uno/kdeglobals" "$SALIDA"
contiene "consulta el siguiente directorio si el primero no tiene el fichero" "OK +$T/global dos/mimeapps.list" "$SALIDA"
igual "conserva la configuración personal" preferencia "$(cat "$T/personal/mimeapps.list")"
igual "las dos bases globales mantienen sus contenidos" "global-uno global-dos" \
    "$(cat "$T/global uno/kdeglobals" "$T/global dos/kdeglobals" | xargs)"

fin
