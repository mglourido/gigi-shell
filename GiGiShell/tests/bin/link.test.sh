#!/usr/bin/env bash
# link.sh: enlaza sin destruir nada (ni lo del usuario ni el origen en el repo) y migra una vez.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades readlink date dirname basename mkdir mv ln rm rmdir cmp grep find sort xargs cat cp mktemp
falso git 'exit 1'
ARBOL=$T/arbol ETC=$T/etc/xdg
copiar link.sh
montar() {
    rm -rf "${CASA:?}" "${ARBOL:?}" "${T:?}/etc"
    mkdir -p "$CASA" "$ARBOL"/{bin/lib,ags/config,hypr,inicializador,rofi,menus,qt6ct,hyprpolkitagent,mime/packages}
    sed "s|/etc/xdg|$ETC|" "$RAIZ/bin/config-xdg.sh" > "$ARBOL/bin/config-xdg.sh"
    cp "$RAIZ/bin/lib/migracion-xdg.sh" "$ARBOL/bin/lib/"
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
mkdir -p "$CASA/.local/share/gigishell"; echo cara > "$CASA/.local/share/gigishell/face.png"
SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 \
    XDG_CONFIG_HOME="$T/xdg" XDG_DATA_HOME="$T/datos" "$COPIA" 2>&1); rc=$?
igual "instalación con XDG propio" 0 "$rc"
for dir in ags hypr inicializador; do
    igual "enlaza $dir desde XDG_CONFIG_HOME" "$ARBOL/$dir" "$(readlink -f "$T/xdg/$dir")"
    [[ ! -e "$CASA/.config/$dir" ]] || fallo "el enlace de $dir quedó en la raíz antigua"
done
igual "recupera calendario y favoritos conservando las preferencias XDG" "antes favoritos actual" \
    "$(cat "$T/xdg/gigishell/calendario.json" "$T/datos/orion/favorites.json" "$T/xdg/gigishell/preferences.json" | xargs)"
igual "enlaza las apps y los tipos MIME donde los buscan" "$ARBOL/rofi/emoji-grid.rasi $ARBOL/qt6ct/qt6ct.conf $ARBOL/mime/packages/text-x-codigo.xml" \
    "$(readlink -f "$T/xdg/rofi/emoji-grid.rasi" "$T/xdg/qt6ct/qt6ct.conf" "$T/datos/mime/packages/text-x-codigo.xml" | xargs)"
[[ ! -e "$CASA/.config/rofi" && ! -e "$CASA/.local/share/mime" ]] || fallo "quedan enlaces de apps en la raíz antigua"
igual "recupera la foto de perfil" cara "$(cat "$T/datos/gigishell/face.png")"
rm "$T/datos/gigishell/face.png"
SALIDA=$(aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 \
    XDG_CONFIG_HOME="$T/xdg" XDG_DATA_HOME="$T/datos" "$COPIA" 2>&1)
[[ ! -e "$T/datos/gigishell/face.png" ]] || fallo "una foto quitada reaparece"
igual "conserva el calendario anterior" antes "$(cat "$CASA/.config/gigishell/calendario.json")"

# La primera migración pudo terminar sin contemplar todos los ajustes.
ajustes="$T/xdg/gigishell"
printf 'pantalla anterior\n' > "$CASA/.config/gigishell/display.json"
printf 'dispositivo anterior\n' > "$CASA/.config/gigishell/devices.json"
printf 'dispositivo actual\n' > "$ajustes/devices.json"
printf 'integrada\n' > "$CASA/.config/gigishell/gpu-perfil"
touch "$CASA/.config/gigishell/"{google-calendar-creds.json,google-calendar-sync.json,wakeup.json}
xdg_link() {
    aislado GIGISHELL="$ARBOL" LINK_BASES_DIFERIDAS=1 XDG_CONFIG_HOME="$T/xdg" XDG_DATA_HOME="$T/datos" "$COPIA" "$@"
}
SALIDA=$(xdg_link --check 2>&1); rc=$?
igual "detecta el ajuste pendiente en una instalación ya migrada" 1 "$rc"
contiene "muestra el ajuste pendiente" "PENDIENTE copiar .*display.json" "$SALIDA"
[[ ! -e "$ajustes/display.json" ]] || fallo "--check copió un ajuste"
SALIDA=$(xdg_link 2>&1); rc=$?
igual "completa la migración existente" 0 "$rc"
igual "recupera pantalla y GPU, y conserva dispositivos" "pantalla anterior dispositivo actual integrada" \
    "$(cat "$ajustes/display.json" "$ajustes/devices.json" "$ajustes/gpu-perfil" | xargs)"
for anterior in google-calendar-creds.json google-calendar-sync.json wakeup.json; do
    [[ ! -e "$ajustes/$anterior" ]] || fallo "reapareció $anterior"
done
rm "$ajustes/display.json"
SALIDA=$(xdg_link 2>&1); rc=$?
igual "la migración adicional es de una sola ejecución" 0 "$rc"
[[ ! -e "$ajustes/display.json" ]] || fallo "reapareció un ajuste borrado"

# Las bases de /etc/xdg: el enlace viejo solo se retira con la base ya instalada.
montar
mkdir -p "$CASA/.config"; ln -s "$ARBOL/kdeglobals" "$CASA/.config/kdeglobals"
correr
[[ -L "$CASA/.config/kdeglobals" ]] || fallo "sin base instalada se conserva el enlace"
mkdir -p "$ETC"; cp_() { echo "$(< "$1")" > "$2"; }
cp_ "$ARBOL/kdeglobals" "$ETC/kdeglobals"; cp_ "$ARBOL/mimeapps.list" "$ETC/mimeapps.list"
DIFERIDAS=0 correr
igual "con la base: retira el enlace" "0 no" "$rc $([[ -e $CASA/.config/kdeglobals ]] && echo si || echo no)"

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
ln -s "$ARBOL/kdeglobals" "$T/personal/kdeglobals"
echo preferencia > "$T/personal/mimeapps.list"
SALIDA=$(aislado GIGISHELL="$ARBOL" XDG_CONFIG_HOME="$T/personal" \
    XDG_CONFIG_DIRS="relativo::$T/global uno:$T/global dos" "$COPIA" 2>&1); rc=$?
igual "acepta bases globales fuera de /etc/xdg" 0 "$rc"
contiene "primera base de KDE" "OK +$T/global uno/kdeglobals" "$SALIDA"
contiene "consulta el siguiente directorio si el primero no tiene el fichero" "OK +$T/global dos/mimeapps.list" "$SALIDA"
igual "retira el enlace en XDG_CONFIG_HOME y conserva el archivo personal" "no preferencia" \
    "$([[ -L $T/personal/kdeglobals ]] && echo si || echo no) $(cat "$T/personal/mimeapps.list")"
igual "las dos bases globales mantienen sus contenidos" "global-uno global-dos" \
    "$(cat "$T/global uno/kdeglobals" "$T/global dos/kdeglobals" | xargs)"

# Una base excluida no cuenta. El archivo local derivado de un enlace deja de
# escribir en el repo y conserva los valores anteriores.
montar
mkdir -p "$T/solo-local" "$T/global sin bases" "$ETC"
cp "$ARBOL/kdeglobals" "$ETC/kdeglobals"
ln -s "$ARBOL/kdeglobals" "$T/solo-local/kdeglobals"
SALIDA=$(aislado GIGISHELL="$ARBOL" XDG_CONFIG_HOME="$T/solo-local" \
    XDG_CONFIG_DIRS="$T/global sin bases" "$COPIA" 2>&1); rc=$?
igual "sin base visible conserva los valores del enlace como archivo editable" "0 no repo kdeglobals" \
    "$rc $([[ -L $T/solo-local/kdeglobals ]] && echo si || echo no) $(cat "$T/solo-local/kdeglobals")"
echo editado > "$T/solo-local/kdeglobals"
igual "editar la configuración local deja intacto el repo" "repo kdeglobals" "$(cat "$ARBOL/kdeglobals")"

# Todo lo versionado en ags/config se queda en el repo: un dato nuevo sin apuntar se iría a $HOME.
eval "$(grep -m1 '^KEEP_IN_REPO=' "$RAIZ/bin/link.sh")"
for f in "$RAIZ"/ags/config/*; do
    [[ " ${KEEP_IN_REPO[*]} " == *" $(basename "$f") "* ]] || fallo "falta en KEEP_IN_REPO: $(basename "$f")"
done
fin
