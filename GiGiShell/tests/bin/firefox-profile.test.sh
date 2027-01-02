#!/usr/bin/env bash
# firefox-profile.sh: en qué perfil de Firefox acaba el user.js y qué pasa si algo falla.
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
GUIONES=$RAIZ/bin
utilidades dirname grep sed sort uniq cat chmod mktemp rm ln mv cmp readlink mkdir rmdir head awk date find
anotar firefox
mkdir -p "$T/guion/lib"
ln -s "$GUIONES/lib/perfiles.sh" "$T/guion/lib/perfiles.sh"
# shellcheck disable=SC2016
copiar firefox-profile.sh '$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../hypr/scripts/lib' "$LIB"
CONF=$CASA/.config/firefox
STORE=$CASA/.config/mozilla/firefox
montar() {
    rm -rf "${CASA:?}/.config/mozilla" "${CONF:?}"
    mkdir -p "$CONF/profiles"
    echo 'user_pref("a.comun", true);' > "$CONF/base.js"
    echo 'user_pref("b.procesos", 4);' > "$CONF/profiles/laptop.js"
    echo 'user_pref("b.procesos", 6);' > "$CONF/profiles/desktop.js"
}
correr() { SALIDA=$(aislado "$COPIA" "$@" 2>&1); rc=$?; }
perfil() { mkdir -p "$STORE/$1"; }
enlazado() { [[ -L "$STORE/$1/user.js" ]] && echo si || echo no; }
# Como lo deja Firefox: el perfil que USA la instalación va en [Install<hash>] (y en installs.ini
# como [<hash>], sin prefijo); el Default=1 de [ProfileN] es el antiguo y suele estar sin usar.
de_fabrica() {
    perfil vieja.default; perfil nueva.default-release
    printf '%s\n' '[Profile1]' 'Name=default' 'IsRelative=1' 'Path=vieja.default' 'Default=1' '' \
        '[Profile0]' 'Name=default-release' 'IsRelative=1' 'Path=nueva.default-release' > "$STORE/profiles.ini"
}

montar; de_fabrica
printf '%s\n' '[0123456789ABCDEF]' 'Default=nueva.default-release' 'Locked=1' > "$STORE/installs.ini"
correr laptop
igual "installs.ini: sale bien" 0 "$rc"
igual "installs.ini manda sobre Default=1" "si no" "$(enlazado nueva.default-release) $(enlazado vieja.default)"
correr status
igual "status coincide" 0 "$rc"
contiene "compone base y perfil" 'b\.procesos", 4' "$(cat "$STORE/nueva.default-release/user.js")"

montar; de_fabrica
printf '%s\n' '' '[Install0123456789ABCDEF]' 'Default=nueva.default-release' >> "$STORE/profiles.ini"
correr desktop
igual "sin installs.ini: la sección Install de profiles.ini" "si no" \
    "$(enlazado nueva.default-release) $(enlazado vieja.default)"

montar; de_fabrica
correr desktop
igual "Firefox antiguo sin secciones de instalación: Default=1" "si no" \
    "$(enlazado vieja.default) $(enlazado nueva.default-release)"

montar; de_fabrica
printf '%s\n' '[AAAA]' 'Default=nueva.default-release' '[BBBB]' 'Default=vieja.default' > "$STORE/installs.ini"
correr laptop
igual "dos instalaciones con perfiles distintos: no elige a ciegas" "1 no no" \
    "$rc $(enlazado vieja.default) $(enlazado nueva.default-release)"

montar
limpiar_registro
correr laptop
igual "sin Firefox abierto nunca: crea el perfil" "0 si" "$rc $(enlazado gigishell.default-release)"
correr status
igual "el perfil creado se reconoce después" 0 "$rc"
no_contiene "la ruta para un almacén nuevo no pregunta la versión" '^firefox' "$(registro)"

# Firefox actual puede conservar un almacén de perfiles creado antes del cambio a XDG.
montar
STORE=$CASA/.mozilla/firefox
perfil existente.default-release
printf '%s\n' '[Install0123456789ABCDEF]' 'Default=existente.default-release' > "$STORE/profiles.ini"
correr laptop
igual "reutiliza un almacén existente" "0 si" "$rc $(enlazado existente.default-release)"
STORE=$CASA/.config/mozilla/firefox
rm -r -- "$CASA/.mozilla"

montar; de_fabrica
echo '// mío' > "$STORE/vieja.default/user.js"
correr laptop; correr desktop
igual "el user.js del usuario se respalda una vez" "// mío" "$(cat "$STORE/vieja.default/user.js.pre-gigishell")"
igual "y no se acumulan copias" 1 "$(ls "$STORE/vieja.default" | grep -c pre-gigishell)"

# Fallo en el último paso: se vuelve al perfil anterior entero.
falso mv "[[ \${!#} == */active-profile.js && \$* != *rollback* ]] && exit 1; exec $(type -P mv) \"\$@\""
antes=$(cat "$CONF/user.js")
correr laptop
igual "falla" 1 "$rc"
igual "user.js anterior intacto" "$antes" "$(cat "$CONF/user.js")"
contiene "selector anterior intacto" 'desktop' "$(readlink "$CONF/active-profile.js")"
igual "sin restos" "" "$(find "$CONF" "$STORE" -name '.*' -type f -o -name '.firefox-profile-rollback.*')"
utilidades dirname mv

montar; de_fabrica
echo 'user_pref("c.texto", "hola");' >> "$CONF/base.js"
correr laptop
igual "fragmento que el validador no admite: no toca nada" "1 no" "$rc $(enlazado vieja.default)"

# Los fragmentos versionados tienen que pasar el validador.
montar
cp "$RAIZ/../.config/firefox/base.js" "$CONF/base.js"
cp "$RAIZ"/../.config/firefox/profiles/*.js "$CONF/profiles/"
correr list
igual "hay fragmentos versionados" 0 "$rc"
while IFS= read -r p; do
    correr "$p"
    igual "fragmentos del repo válidos ($p)" "0" "$rc"
done <<< "$SALIDA"

montar; de_fabrica
correr laptop
rm "$CONF/profiles/desktop.js"
correr status
igual "retirar un perfil inactivo no invalida el activo" 0 "$rc"
mv "$CONF/profiles/laptop.js" "$CONF/profiles/laptop-silencioso.js"
correr current
igual "current rechaza el enlace al perfil retirado" 1 "$rc"
correr laptop-silencioso
igual "se puede aplicar un perfil con nombre nuevo" 0 "$rc"
correr status
igual "status comprueba el nuevo user.js" 0 "$rc"
contiene "status reconoce el nombre completo" 'activo: laptop-silencioso' "$SALIDA"
fin
