#!/usr/bin/env bash
# install.sh: las funciones que borran, escriben en /etc o deciden por hardware. Se extraen del
# instalador y se ejecutan sueltas; el instalador entero no se lanza nunca desde aquí.
source "$(dirname "$(readlink -f "$0")")/hypr/scripts/_aislado.sh"
RAIZ=$(readlink -f "$(dirname "$0")/..")
utilidades cat sed id mktemp rm rmdir mkdir chmod xargs grep
FUNCIONES=$T/funciones.sh
# funcion NOMBRE… → añade a $FUNCIONES la definición tal cual está en install.sh: desde su cabecera
# hasta el primer `}` con el que bash ya la entiende entera.
funcion() {
    local n def inicio cierre
    for n in "$@"; do
        def= inicio=$(grep -n -m1 "^$n() *{" "$RAIZ/install.sh"); inicio=${inicio%%:*}
        if [[ -n "$inicio" ]]; then
            for cierre in "$inicio" $(awk -v i="$inicio" 'NR > i && /^ *}$/ { print NR }' "$RAIZ/install.sh"); do
                def=$(sed -n "${inicio},${cierre}p" "$RAIZ/install.sh")
                bash -n <<< "$def" 2>/dev/null && break
                def=
            done
        fi
        [[ -n "$def" ]] || { echo "FALLO: install.sh ya no define $n"; exit 1; }
        printf '%s\n' "$def" >> "$FUNCIONES"
    done
}
funcion info warn die reservar_backup preguntar_si_no preguntar_eleccion elegir_perfil aplicar_perfil \
    tiene_bateria detectar_perfil_gpu ruta_config_usuario ruta_ajuste_previo caches_paquetes anotar_caches limpiar_temporales \
    instalar_sudoers paquetes_instalar run_interactive perfil_actual ya_instalado relanzar_instalador_nuevo \
    comprobar_pacman_libre asegurar_ayudante_aur rust_listo asegurar_rust shell_de_login_es \
    configure_default_shell esperar_descargas_de_fondo resumen_degradado venv_sirve generar_locale \
    elegir_ananicy_ags instalar_regla_ananicy_ags install_packages base_xdg_es_nuestra \
    preguntar_rutas_servicios cargar_rutas_servicios avisar_ruta_no_leida
sed -i -e "s|/sys/class/power_supply|$T/energia|g" -e "s|/sys/bus/pci/devices|$T/pci|g" \
    -e "s|/var/lib/pacman/db.lck|$T/db.lck|g" -e "s|/proc/\[0-9\]\*/comm|$T/proc/[0-9]*/comm|" \
    -e "s|/proc/}|$T/proc/}|" -e "s|/etc/shells|$T/shells|g" -e "s|/etc/locale.gen|$T/locale.gen|g" \
    -e "s|/etc/ananicy.d/|$T/ananicy.d/|g" "$FUNCIONES"
# guion CUERPO → lo ejecuta con las funciones cargadas y las mismas opciones que el instalador.
guion() {
    limpiar_registro
    printf 'set -euo pipefail\nDEGRADED=() PAQUETES_FALLIDOS=()\nsource %q\n%s\n' "$FUNCIONES" "$1" > "$T/guion.sh"
    SALIDA=$(aislado "$BASH_REAL" "$T/guion.sh" 2>&1); rc=$?
}

# ── Copias de seguridad ──
mkdir -p "$T/copia"; echo previa > "$T/copia/dato"
guion "BACKUP_BASE='$T/copia' BACKUP_RESERVADO=0; reservar_backup; echo \"\$BACKUP\"; reservar_backup; echo \"\$BACKUP\""
igual "una carpeta que ya existe no se reutiliza, y la reservada sí" "$T/copia-1 $T/copia-1" "$(xargs <<< "$SALIDA")"

# ── Temporales: solo lo que creó esta instalación ──
montar_caches() {
    rm -rf "${CASA:?}/.cache" "${CASA:?}/go"
    mkdir -p "$CASA/.cache/yay/mio" "$CASA/.cache/gigishell/cargo"
}
limpieza() {   # RUST_FALLO
    montar_caches
    guion "declare -A CACHES_PREVIAS=(); CACHES_ANOTADAS=0 RUST_FALLO=$1
anotar_caches; mkdir -p \"\$HOME/.cache/yay/nuevo\" \"\$HOME/go/pkg/mod\"; chmod a-w \"\$HOME/go/pkg/mod\"
limpiar_temporales"
}
quedan() { for d in .cache/yay/mio .cache/yay/nuevo .cache/gigishell/cargo go; do [[ -e $CASA/$d ]] && echo -n "si " || echo -n "no "; done; }
limpieza 0
igual "conserva la caché previa y borra la nueva" "si no no no " "$(quedan)"
limpieza 1
igual "con un binario sin compilar, la caché de cargo se queda" "si no si no " "$(quedan)"
montar_caches
guion 'declare -A CACHES_PREVIAS=(); CACHES_ANOTADAS=0 RUST_FALLO=0; limpiar_temporales'
[[ -d $CASA/.cache/yay/mio ]] || fallo "sin haber anotado las cachés no se borra ninguna de paquetes"

# ── sudoers: nunca se instala sin validar ──
printf '__GIGISHELL_USER__ ALL=(root) NOPASSWD: X\n' > "$T/plantilla"
utilidades bash cp mv flock
DESTINO_SUDOERS=$T/gigishell-prueba
falso sudo '"$@"'
falso install "echo \"install \$*\" >> '$REG'; cp \"\${@: -2:1}\" \"\${@: -1}\""
falso visudo 'exit 1'
guion "GIGISHELL='$RAIZ'; instalar_sudoers '$T/plantilla' '$DESTINO_SUDOERS' aviso || echo rechazada"
contiene "no valida: avisa" 'rechazada' "$SALIDA"
no_contiene "y no la instala" '^install' "$(registro)"
falso visudo "if [[ \$1 == -c ]]; then printf '%s: parsed OK\n' '$DESTINO_SUDOERS'; fi"
guion "GIGISHELL='$RAIZ'; instalar_sudoers '$T/plantilla' '$DESTINO_SUDOERS' aviso"
contiene "válida: con modo 440" '^install -o root -g root -m440 ' "$(registro)"
contiene "con el usuario real" "^$(id -un) ALL" "$(cat "$DESTINO_SUDOERS")"
echo anterior > "$DESTINO_SUDOERS"
falso visudo '[[ $1 == -cf ]]'
guion "GIGISHELL='$RAIZ'; instalar_sudoers '$T/plantilla' '$DESTINO_SUDOERS' aviso || echo rechazada"
igual "si el conjunto deja de validar, restaura la regla anterior" anterior "$(cat "$DESTINO_SUDOERS")"
rm -- "$DESTINO_SUDOERS"
falso visudo 'exit 0'
guion "GIGISHELL='$RAIZ'; instalar_sudoers '$T/plantilla' '$DESTINO_SUDOERS' aviso || echo rechazada"
[[ ! -e "$DESTINO_SUDOERS" ]] || fallo "si sudo no lee la regla nueva, no se deja instalada"
falso visudo "[[ \$1 == -cf ]] && exit 0; printf '%s: parsed OK\n' '$DESTINO_SUDOERS'; exit 1"
guion "GIGISHELL='$RAIZ'; instalar_sudoers '$T/plantilla' '$DESTINO_SUDOERS' aviso"
[[ -f "$DESTINO_SUDOERS" ]] || fallo "un fichero ajeno con malos permisos no impide instalar la regla"

# ── Bases de /etc/xdg: se actualizan las nuestras y se respetan las demás ──
utilidades git cmp realpath stat
BX=$T/bases; mkdir -p "$BX/casa/GiGiShell" "$BX/xdg"
gitbx() { git --git-dir="$BX/repo" --work-tree="$BX/casa" -c user.name=x -c user.email=x@x -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"; }
git init -q --bare "$BX/repo"
for v in vieja nueva; do
    echo "$v" > "$BX/casa/GiGiShell/kdeglobals"; echo "$v" > "$BX/casa/GiGiShell/mimeapps.list"
    (cd "$BX/casa" && gitbx add GiGiShell && gitbx commit -qm "$v")
done
sed -n '/^    bases_xdg_ok=1$/,/^    done$/p' "$RAIZ/install.sh" > "$T/bases.sh"
grep -q base_xdg_es_nuestra "$T/bases.sh" || fallo "el paso de las bases ya no se puede extraer"
echo vieja > "$BX/xdg/kdeglobals"; echo editada > "$BX/xdg/mimeapps.list"
falso install 'cp "${@: -2:1}" "${@: -1}"'
guion "GIGISHELL='$BX/casa/GiGiShell' XDG_CONFIG_DIRS='$BX/xdg'; declare -A RUTAS_PEDIDAS=()
gigishell() { git --git-dir='$BX/repo' --work-tree='$BX/casa' \"\$@\"; }
source '$RAIZ/bin/config-xdg.sh'; source '$RAIZ/bin/rutas-servicios.sh'; directorio_administrado() { :; }
cd '$BX/casa'; source '$T/bases.sh'"
igual "una base nuestra de una versión anterior se actualiza" nueva "$(cat "$BX/xdg/kdeglobals")"
igual "una base editada se conserva" editada "$(cat "$BX/xdg/mimeapps.list")"
contiene "y se dice cómo reemplazarla" 'sudo install -Dm644 .*/mimeapps.list' "$SALIDA"

# Con una ruta guardada, la base va allí aunque la sesión no la lea, y la de antes no se toca.
echo vieja > "$BX/xdg/kdeglobals"
guion "GIGISHELL='$BX/casa/GiGiShell' XDG_CONFIG_DIRS='$BX/xdg'; declare -A RUTAS_PEDIDAS=([kde]='$BX/otra ruta')
gigishell() { git --git-dir='$BX/repo' --work-tree='$BX/casa' \"\$@\"; }
source '$RAIZ/bin/config-xdg.sh'; source '$RAIZ/bin/rutas-servicios.sh'; directorio_administrado() { :; }
mkdir -p '$BX/otra ruta'; cd '$BX/casa'; source '$T/bases.sh'"
igual "la base va a la ruta guardada" nueva "$(cat "$BX/otra ruta/kdeglobals")"
igual "sin tocar la anterior" vieja "$(cat "$BX/xdg/kdeglobals")"
contiene "y avisa de que no se lee" 'kde: instalado en .*otra ruta/kdeglobals, pero el servicio no lee esa ruta todavía' "$SALIDA"

# ── Rutas de servicio: lo respondido se guarda y lo guardado manda ──
utilidades jq realpath mv dirname
RUTAS_JSON="$CASA/.config/gigishell/rutas-servicios.json"
rutas() {   # RESPUESTAS → las da una por línea; vacío = no se pregunta (actualizar)
    sed -i "s|</dev/tty|<\&9|g" "$FUNCIONES"
    printf '%b' "$1" > "$T/respuestas"
    guion "GIGISHELL='$RAIZ'; declare -A RUTAS_PEDIDAS=(); source '$RAIZ/bin/config-xdg.sh'; source '$RAIZ/bin/rutas-guardadas.sh'
preguntar_si_no() { :; }; exec 9< '$T/respuestas'
[[ -s '$T/respuestas' ]] && preguntar_rutas_servicios
cargar_rutas_servicios; printf '<%s>' \"\${RUTAS_PEDIDAS[udev]:-}\" \"\${RUTAS_PEDIDAS[sddm]:-}\""
}
echo '{"udev":"/opt/u","sddm":"/opt/s"}' > "$RUTAS_JSON"
rutas ''
igual "al actualizar se leen sin preguntar" "</opt/u></opt/s>" "$SALIDA"
rutas '\n\n\n\n\n\n\n'
contiene "en blanco conserva lo guardado en Ajustes" "</opt/u></opt/s>" "$SALIDA"
rutas '\n\nauto\n\n\n/opt/mi sddm/\n\n'
contiene "«auto» detecta y una ruta nueva sustituye" "<></opt/mi sddm>" "$SALIDA"
igual "y queda guardado" '{"sddm":"/opt/mi sddm"}' "$(jq -c . "$RUTAS_JSON")"
rutas '\n\n/opt/u\e[D\n\n\n\n\n'
contiene "una flecha pulsada no entra en la ruta" "<></opt/mi sddm>" "$SALIDA"
echo '{' > "$RUTAS_JSON"
rutas '\n\n/opt/n\n\n\n\n\n'
contiene "si no se puede guardar, esta instalación usa lo respondido" "</opt/n><>" "$SALIDA"
igual "sin pisar el JSON ilegible" '{' "$(< "$RUTAS_JSON")"
rm -- "$RUTAS_JSON"

# ── Idioma de las fechas (el LC_TIME de env.lua) ──
utilidades tee grep sed
contiene "install.sh genera el idioma que fija env.lua" "^ *generar_locale $(sed -n 's/^hl\.env("LC_TIME", "\(.*\)")$/\1/p' "$RAIZ/hypr/gigishell/env.lua")$" "$(< "$RAIZ/install.sh")"
falso sudo '"$@"'
falso locale-gen "echo locale-gen >> '$REG'"
falso locale 'echo C'
activas() { grep -c '^es_ES\.UTF-8 UTF-8 *$' "$T/locale.gen"; }
idioma() { printf '%s\n' "$@" > "$T/locale.gen"; guion 'generar_locale es_ES.UTF-8'; }
idioma '#es_ES.UTF-8 UTF-8  ' '#es_ES ISO-8859-1  '
igual "descomenta su línea, con los espacios de glibc, sin duplicarla" "1 2" "$(activas) $(grep -c . "$T/locale.gen")"
igual "y lo genera" locale-gen "$(registro)"
idioma '# otra cosa'
igual "sin línea, la añade" "1" "$(activas)"
idioma 'es_ES.UTF-8 UTF-8  '
igual "activa pero sin generar: la genera sin repetirla" "1 locale-gen" "$(activas) $(registro)"
mv "$T/locale.gen" "$T/locale alternativo"
ln -s "$T/locale alternativo" "$T/locale.gen"
idioma '#es_ES.UTF-8 UTF-8 '
[[ -L "$T/locale.gen" ]] || fallo "conserva el enlace a locale.gen"
igual "descomenta en la configuración que lee locale-gen" 'es_ES.UTF-8 UTF-8' "$(< "$T/locale alternativo")"
rm -- "$T/locale.gen"
falso locale 'printf "C\nes_ES.utf8\n"'
idioma '#es_ES.UTF-8 UTF-8  '
igual "ya generado: no toca nada ni pide permisos" "0 " "$(activas) $(registro)"
falso locale 'echo C'
falso locale-gen 'exit 1'
printf '#es_ES.UTF-8 UTF-8\n' > "$T/locale.gen"
guion 'generar_locale es_ES.UTF-8; echo "sigue ${#DEGRADED[@]}"'
contiene "si falla, avisa y la instalación sigue" '^sigue 1$' "$SALIDA"

# ── Ananicy: elección para el panel ──
elegir_ananicy() {
    guion "MODO_INSTALACION=$1 ACTUALIZAR=$2 INTERACTIVE=$3
elegir_ananicy_ags '$T/ananicy-ags'"
}
falso systemctl 'exit 1'
elegir_ananicy completa 0 0
igual "la instalación completa ofrece Ananicy aunque falte" si "$SALIDA"
elegir_ananicy sin-paquetes 0 0
igual "sin gestionar paquetes, hace falta un servicio activo o habilitado" "" "$SALIDA"
elegir_ananicy completa 1 1
igual "una actualización sin elección previa no activa nada" "" "$SALIDA"
printf 'si\n' > "$T/ananicy-ags"
elegir_ananicy completa 1 1
igual "una actualización conserva el sí aunque falte el servicio" si "$SALIDA"
falso systemctl '[[ $1 == is-enabled && $3 == ananicy-cpp.service ]]'
elegir_ananicy sin-paquetes 0 0
igual "sin gestionar paquetes, permite usar el servicio habilitado" si "$SALIDA"
printf 'no\n' > "$T/ananicy-ags"
elegir_ananicy completa 1 1
igual "una actualización conserva el no aunque Ananicy esté habilitado" no "$SALIDA"

utilidades install
instalar_regla="instalar_regla_ananicy_ags '$RAIZ/system/ananicy/gigishell-ags.rules'"
falso systemctl 'exit 1'
guion "$instalar_regla"
contiene "si falló la instalación del paquete, avisa" 'No encontré ananicy-cpp.service' "$SALIDA"
[[ ! -e "$T/ananicy.d/gigishell-ags.rules" ]] || fallo "sin servicio no escribe la regla"
falso systemctl "case \$1 in
    cat) exit 0 ;;
    enable) [[ -f '$T/ananicy.d/gigishell-ags.rules' ]] || exit 1 ;;
    *) exit 1 ;;
esac
printf '%s\n' \"\$*\" >> '$REG'"
guion "$instalar_regla"
igual "instala la prioridad del panel" '{ "name": "gigishell-ags", "nice": -6 }' \
    "$(cat "$T/ananicy.d/gigishell-ags.rules")"
igual "habilita y arranca el servicio después de instalar la regla" 'enable --now ananicy-cpp.service' "$(registro)"
falso systemctl "case \$1 in cat|is-active) exit 0 ;; esac; printf '%s\n' \"\$*\" >> '$REG'"
printf 'ajuste local\n' > "$T/ananicy.d/gigishell-ags.rules"
guion "$instalar_regla"
igual "recarga Ananicy si ya está activo" 'try-reload-or-restart ananicy-cpp.service' "$(registro)"
igual "conserva una regla que el usuario ya personalizó" 'ajuste local' "$(cat "$T/ananicy.d/gigishell-ags.rules")"

# ── Paquetes ──
ayudante() {   # código de -Syu; el paquete `malo` falla siempre
    falso yay "echo \"yay \$*\" >> '$REG'; [[ \$1 == -Syu ]] && exit $1; [[ \${!#} != malo ]]"
}
falso pacman '[[ $2 == puesto ]]'
instalar='AYUDANTE_AUR=yay INTERACTIVE=0; run_interactive() { "$@"; }
paquetes_instalar puesto bueno malo; echo "fallidos=${PAQUETES_FALLIDOS[*]}"'
ayudante 0; guion "ASSUME_YES=0; $instalar"
igual "todo junto, y sin --noconfirm si no se dio permiso" "yay -Syu --needed puesto bueno malo" "$(registro)"
ayudante 1; guion "ASSUME_YES=0; $instalar"
igual "rechazado o fallido sin permiso: se detiene sin reintentar" "1 1" "$rc $(grep -c yay "$REG")"
guion "ASSUME_YES=1; $instalar"
contiene "con permiso, reintenta uno a uno y anota el culpable" '^fallidos=malo$' "$SALIDA"
no_contiene "sin reinstalar lo que ya está" ' puesto$' "$(grep -- ' -S ' "$REG")"

instalar_con_ananicy() {
    guion "ANANICY_AGS=$1 GPU_PERFIL='$T/gpu-perfil' DESARROLLO=0 TLP_HABILITADO=0 gestor_energia_activo=0
sudo_prime() { :; }
asegurar_ayudante_aur() { AYUDANTE_AUR=yay; }
run_interactive() { \"\$@\"; }
ASSUME_YES=0
install_packages"
    igual "el paso de paquetes termina bien" 0 "$rc"
}
ayudante 0
falso systemctl 'exit 0'
falso pacman 'exit 1'
instalar_con_ananicy si
contiene "Ananicy se incluye en la misma transacción que AGS" '^yay -Syu --needed .* aylurs-gtk-shell-git libastal-meta ananicy-cpp$' "$(registro)"
instalar_con_ananicy no
no_contiene "con no, omite Ananicy" 'ananicy-cpp' "$(registro)"
falso pacman '[[ $1 == -T && $2 == ananicy-cpp ]]'
instalar_con_ananicy si
no_contiene "con Ananicy instalado, omite el paquete" 'ananicy-cpp' "$(registro)"

# ── Perfil de GPU ──
equipo() {   # con_batería vendor…
    rm -rf "${T:?}/pci" "${T:?}/energia"; mkdir -p "$T/pci" "$T/energia/AC"
    echo Mains > "$T/energia/AC/type"
    if (( $1 )); then mkdir "$T/energia/BAT0"; echo Battery > "$T/energia/BAT0/type"; fi
    shift
    local i=0 v
    for v in "$@"; do
        i=$((i + 1)); mkdir "$T/pci/$i"; echo 0x030000 > "$T/pci/$i/class"; echo "$v" > "$T/pci/$i/vendor"
    done
}
perfil() { equipo "$@"; guion 'detectar_perfil_gpu || echo ninguno'; echo "$SALIDA"; }
igual "portátil híbrido" laptop-hibrida "$(perfil 1 0x8086 0x10de)"
igual "sobremesa con iGPU y NVIDIA" sobremesa-nvidia "$(perfil 0 0x8086 0x10de)"
igual "sobremesa AMD" sobremesa-amd "$(perfil 0 0x1002)"
igual "portátil AMD" integrada "$(perfil 1 0x1002)"
igual "Intel" integrada "$(perfil 0 0x8086)"
igual "sin GPU reconocida" ninguno "$(perfil 0 0x1234)"
for p in laptop-hibrida sobremesa-nvidia sobremesa-amd integrada; do
    [[ -f $RAIZ/hypr/gigishell/gpu/$p.lua ]] || fallo "perfil detectable sin módulo: $p"
done

guion "XDG_CONFIG_HOME='$T/config GPU'; ruta_config_usuario"
igual "la configuración vive en XDG_CONFIG_HOME" "$T/config GPU" "$SALIDA"
guion 'XDG_CONFIG_HOME=relativo; ruta_config_usuario'
igual "ignora un XDG_CONFIG_HOME relativo" "$CASA/.config" "$SALIDA"
mkdir -p "$T/config GPU/gigishell"
printf 'integrada\n' > "$CASA/.config/gigishell/gpu-perfil"
guion "ruta_ajuste_previo '$T/config GPU/gigishell/gpu-perfil'"
igual "antes de migrar, carga la elección de GPU anterior" "$CASA/.config/gigishell/gpu-perfil" "$SALIDA"
touch "$T/config GPU/gigishell/.migracion-xdg-ajustes"
guion "ruta_ajuste_previo '$T/config GPU/gigishell/gpu-perfil'"
igual "después de migrar, ignora el perfil antiguo" "$T/config GPU/gigishell/gpu-perfil" "$SALIDA"

# Copia de lib/bateria.sh (esto corre antes de clonar): tienen que decidir lo mismo.
source "$RAIZ/hypr/scripts/lib/bateria.sh"
for caso in 'Battery System 1' 'Battery - -' 'Battery Device 1' 'Battery - 0' 'Mains - -'; do
    read -r tipo alcance presente <<< "$caso"
    rm -rf "${T:?}/energia"; mkdir -p "$T/energia/X"
    echo "$tipo" > "$T/energia/X/type"
    [[ $alcance == - ]] || echo "$alcance" > "$T/energia/X/scope"
    [[ $presente == - ]] || echo "$presente" > "$T/energia/X/present"
    guion 'tiene_bateria && echo si || echo no'
    SUMINISTROS=$T/energia
    igual "batería como en la librería: $caso" "$(buscar_baterias && echo si || echo no)" "$SALIDA"
done

# ── Actualizar no pregunta ──
guion 'INTERACTIVE=1 ACTUALIZAR=1; preguntar_eleccion x no || echo no; preguntar_eleccion x si && echo si
elegir_perfil Kitty laptop; elegir_perfil Kitty ""'
igual "vale lo predeterminado y se conserva el perfil" "no si conservar auto" "$(xargs <<< "$SALIDA")"

# ── Sin terminal (`curl | bash`): nada puede leer el resto del script ──
guion 'INTERACTIVE=0 ASSUME_YES=1; printf resto | { run_interactive cat; printf "|"; cat; }'
igual "una orden no se come la entrada del instalador" "|resto" "$SALIDA"
guion 'INTERACTIVE=0 ASSUME_YES=0; run_interactive echo hecho'
igual "sin terminal ni permiso, se detiene" 1 "$rc"
no_contiene "sin ejecutar la orden" '^hecho$' "$SALIDA"

# ── Perfil ya elegido ──
utilidades readlink ln touch cut mv
mkdir -p "$T/perfiles"; touch "$T/perfiles/"{laptop,desktop,laptop-silencioso}.conf
leer_perfil() {
    guion "perfil_actual '$1' '$T/perfiles' conf || echo ninguno"
}
for par in laptop:laptop desktop:desktop laptop-silencioso:laptop-silencioso ausente:ninguno; do
    ln -sfn "$T/perfiles/${par%:*}.conf" "$T/activo.conf"
    leer_perfil "$T/activo.conf"
    igual "perfil que apunta a ${par%:*}" "${par#*:}" "$SALIDA"
done
mkdir -p "$T/mi-laptop"; touch "$T/mi-laptop/desktop.conf"
ln -sfn "$T/mi-laptop/desktop.conf" "$T/activo.conf"
leer_perfil "$T/activo.conf"
igual "un destino fuera del catálogo no cuenta" ninguno "$SALIDA"
leer_perfil "$T/perfiles/laptop.conf"
igual "un fichero suelto no es una elección" ninguno "$SALIDA"

falso selector 'case "$1" in current|status) exit 1 ;; *) echo "seleccionado: $1" ;; esac'
guion "ACTUALIZAR=1 INTERACTIVE=0; KITTY_PROFILE=conservar
aplicar_perfil Kitty '$BIN/selector' KITTY_PROFILE 0"
contiene "si al actualizar falta la variante activa, intenta auto" '^seleccionado: auto$' "$SALIDA"
guion "ACTUALIZAR=1 INTERACTIVE=0; KITTY_PROFILE=conservar
aplicar_perfil Kitty '$BIN/selector' KITTY_PROFILE 1"
no_contiene "conservar explícito respeta incluso un selector desaparecido" '^seleccionado:' "$SALIDA"

falso selector 'case "$1" in current) echo laptop-silencioso ;; status) exit 1 ;; *) echo "seleccionado: $1" ;; esac'
guion "ACTUALIZAR=1 INTERACTIVE=0; FIREFOX_PROFILE=conservar
aplicar_perfil Firefox '$BIN/selector' FIREFOX_PROFILE 0"
contiene "repara la configuración efectiva conservando la variante" '^seleccionado: laptop-silencioso$' "$SALIDA"

# ── ¿Ya instalado? ──
instalado() {   # qué quitar
    rm -rf "${CASA:?}/.local" "${CASA:?}/GiGiShell" "${CASA:?}/.config/ags"
    mkdir -p "$CASA/.local/share/gigishell/repo.git" "$CASA/GiGiShell/ags"
    touch "$CASA/.local/share/gigishell/repo.git/HEAD" "$CASA/GiGiShell/ags/app.ts"
    ln -s "$CASA/GiGiShell/ags" "$CASA/.config/ags"
    case $1 in
        repo) rm "$CASA/.local/share/gigishell/repo.git/HEAD" ;;
        arbol) rm "$CASA/GiGiShell/ags/app.ts" ;;
        enlace) rm "$CASA/.config/ags" ;;
        otro) ln -sfn "$T/perfiles" "$CASA/.config/ags" ;;
    esac
    guion 'DOTGIT="$HOME/.local/share/gigishell/repo.git" GIGISHELL="$HOME/GiGiShell"
ya_instalado && echo si || echo no'
    echo "$SALIDA"
}
igual "repo, árbol y enlace" si "$(instalado nada)"
for falta in repo arbol enlace otro; do
    igual "instalación a medias ($falta): se instala entera" no "$(instalado $falta)"
done

# ── Relanzar el instalador nuevo al actualizar ──
utilidades bash
# `git` solo sabe dar el hash del script en disco; `gigishell` se define en el guion.
falso git 'echo h-local'
relanzar() {   # hash_en_HEAD hash_en_origin [ascendiente] [fetch] [modo]
    guion "BRANCH=main MODO_INSTALACION=${5:-completa}
gigishell() {
    case \$1 in
        fetch) return ${4:-0} ;;
        rev-parse) [[ \$4 == HEAD:* ]] && echo $1 || echo $2 ;;
        merge-base) return ${3:-0} ;;
        show) echo 'echo NUEVO \"\$@\"' ;;
    esac
}
relanzar_instalador_nuevo; echo sigue"
}
relanzar h-local h-nuevo
contiene "hay otro en origin: sigue con ese, actualizando" '^NUEVO --actualizar$' "$SALIDA"
no_contiene "y el viejo no continúa" '^sigue$' "$SALIDA"
relanzar h-local h-nuevo 0 0 sin-paquetes
contiene "conserva el modo sin paquetes" '^NUEVO --actualizar --sin-paquetes$' "$SALIDA"
for caso in "h-local h-local:el de origin es el mismo" "h-otro h-nuevo:el local tiene ediciones" \
    "h-local h-nuevo 1:hay commits sin subir"; do
    relanzar ${caso%%:*}
    contiene "${caso#*:}: sigue con el suyo" '^sigue$' "$SALIDA"
    no_contiene "${caso#*:}: no lo cambia" 'NUEVO' "$SALIDA"
done
relanzar h-local h-nuevo 0 1
igual "sin poder consultar origin, se detiene" 1 "$rc"
rm -f "${BIN:?}/git"

# ── Base de pacman bloqueada ──
mkdir -p "$T/proc/77"
guion 'comprobar_pacman_libre; echo libre'
contiene "sin candado, adelante" '^libre$' "$SALIDA"
touch "$T/db.lck"; echo pacman > "$T/proc/77/comm"
guion 'comprobar_pacman_libre; echo libre'
contiene "otro gestor en marcha: dice cuál" 'en marcha \(pacman, PID 77\)' "$SALIDA"
no_contiene "y no sigue" '^libre$' "$SALIDA"
no_contiene "ni aconseja borrar el candado en uso" 'sudo rm' "$SALIDA"
echo bash > "$T/proc/77/comm"
guion 'comprobar_pacman_libre; echo libre'
contiene "candado huérfano: cómo quitarlo" 'sudo rm ' "$SALIDA"
igual "y se detiene" 1 "$rc"
[[ -e $T/db.lck ]] || fallo "el candado no lo borra el instalador"
rm -f "${T:?}/db.lck"

# ── Ayudante de AUR ──
aur() {
    guion 'AYUDANTE_ELEGIDO=paru ASSUME_YES=1; run_interactive() { "$@"; }
asegurar_ayudante_aur; echo "usa=$AYUDANTE_AUR"'
}
falso sudo "echo \"sudo \$*\" >> '$REG'"
rm -f "${BIN:?}/yay"; falso paru 'exit 0'; aur
contiene "con paru instalado se usa paru" '^usa=paru$' "$SALIDA"
falso yay 'exit 0'; aur
contiene "con los dos, yay" '^usa=yay$' "$SALIDA"
igual "y no se instala nada" "" "$(registro)"
rm -f "${BIN:?}/yay" "${BIN:?}/paru"
falso git "echo \"git \$*\" >> '$REG'; mkdir -p \"\${!#}\""
falso makepkg "echo \"makepkg \$*\" >> '$REG'; echo \"dir=\$PWD\" >> '$REG'; printf '#!%s\\n' '$BASH_REAL' > '$BIN/paru'; chmod +x '$BIN/paru'"
aur
contiene "sin ninguno, compila el elegido" '^usa=paru$' "$SALIDA"
contiene "con las herramientas de compilar antes" '^sudo pacman -Syu --needed --noconfirm base-devel git$' "$(registro)"
contiene "desde su repositorio de AUR" '^git clone --depth 1 https://aur.archlinux.org/paru-bin.git ' "$(registro)"
contiene "con makepkg" '^makepkg -si --noconfirm$' "$(registro)"
dir=$(sed -n 's/^dir=//p' "$REG")
[[ -n $dir && ! -e $dir ]] || fallo "la carpeta de compilación no se borra: $dir"
rm -f "${BIN:?}/paru"
falso git 'exit 128'; aur
igual "si no se puede clonar, se detiene" 1 "$rc"
no_contiene "sin seguir" '^usa=' "$SALIDA"

# ── Rust ──
rust() { guion 'asegurar_rust; echo listo'; }
falso cargo 'exit 0'; falso cc 'exit 0'
anotar rustup curl; falso sh "echo \"sh \$*\" >> '$REG'"
rust
contiene "con cargo que responde" '^listo$' "$SALIDA"
igual "no instala nada" "" "$(registro)"
# El proxy de `rustup` sin toolchain existe pero no compila.
falso cargo "[[ -e '$T/toolchain' ]]"
falso rustup "echo \"rustup \$*\" >> '$REG'; : > '$T/toolchain'"
rm -f "${T:?}/toolchain"; rust
contiene "rustup sin toolchain: pone la estable" '^rustup default stable$' "$(registro)"
contiene "y sigue" '^listo$' "$SALIDA"
no_contiene "sin bajar nada con curl" '^curl' "$(registro)"
rm -f "${BIN:?}/rustup" "${BIN:?}/cargo"
rust
contiene "sin Rust: instalador oficial por https" '^curl --proto =https --tlsv1.2 -sSf https://sh.rustup.rs$' "$(registro)"
igual "si aun así no hay cargo, se cancela" 1 "$rc"
no_contiene "sin seguir" '^listo$' "$SALIDA"
falso cargo 'exit 0'; rm -f "${BIN:?}/cc"; rust
contiene "sin enlazador, se cancela diciéndolo" 'no un enlazador' "$SALIDA"
igual "con error" 1 "$rc"

# ── Shell de inicio: nunca tumba la instalación ──
utilidades grep
printf '#!%s\n' "$BASH_REAL" > "$BIN/zsh"; chmod +x "$BIN/zsh"
touch "$T/fish"
falso getent "read -r s < '$T/shell-actual'; echo \"yo:x:1:1::/h:\$s\""
falso id 'echo yo'
cambiar() {   # CAMBIAR_SHELL shell_actual
    echo "$2" > "$T/shell-actual"
    guion "CAMBIAR_SHELL=$1; configure_default_shell; echo fin"
    contiene "configure_default_shell nunca es fatal" '^fin$' "$SALIDA"
}
chsh_que() { falso sudo "echo \"sudo \$*\" >> '$REG'; $1"; }
chsh_que "echo '$BIN/zsh' > '$T/shell-actual'"
: > "$T/shells"; cambiar 1 "$T/fish"
contiene "zsh fuera de /etc/shells: avisa" 'no figura en' "$SALIDA"
igual "y no llama a chsh" "" "$(registro)"
echo "$BIN/zsh" > "$T/shells"
cambiar 0 "$T/fish"
igual "sin haberlo pedido no se cambia" "" "$(registro)"
ln -sf "$BIN/zsh" "$T/zsh-enlace"; cambiar 1 "$T/zsh-enlace"
contiene "ya es zsh por otra ruta" 'ya es el shell' "$SALIDA"
igual "no se repite chsh" "" "$(registro)"
cambiar 1 "$T/fish"
contiene "cambia el shell del usuario" "^sudo chsh -s $BIN/zsh yo\$" "$(registro)"
contiene "y lo confirma" 'quedó como shell' "$SALIDA"
chsh_que 'exit 0'; cambiar 1 "$T/fish"
contiene "chsh sale con 0 sin cambiar nada: se avisa" 'No se pudo cambiar' "$SALIDA"
no_contiene "sin darlo por hecho" 'quedó como shell' "$SALIDA"

# ── Entornos de Python (gestos): se rehacen tras una actualización mayor de Python ──
utilidades readlink mv python3
python3 -m venv --without-pip "$T/venv"
sirve() { guion "venv_sirve '$T/venv' && echo si || echo no"; echo "$SALIDA"; }
igual "recién creado sirve" si "$(sirve)"
# Como queda al pasar Arch a otra versión: el intérprete sigue ahí y los paquetes son de la anterior.
mv "$T"/venv/lib/python3.* "$T/venv/lib/python0.0"
[[ -x $T/venv/bin/python ]] || fallo "el caso necesita un intérprete que siga siendo ejecutable"
igual "con los paquetes de otra versión no sirve" no "$(sirve)"
rm "$T/venv/bin/python"
igual "sin intérprete no sirve" no "$(sirve)"

# ── SDDM: la plantilla, el tema y lo que Ajustes > Cuenta hubiera dejado ──
# El bloque entero del paso `sddm` menos la activación (systemctl), con /etc y /usr en el temporal.
utilidades awk sed install cp chmod mv rmdir rm mktemp id cat cmp ls
SDDM=$T/sddm-paso.sh
ini_paso=$(grep -n -m1 '^ *SDDM_PLANTILLA="\$GIGISHELL' "$RAIZ/install.sh"); ini_paso=${ini_paso%%:*}
fin_paso=$(grep -n -m1 '^ *# --- Activación (el symlink' "$RAIZ/install.sh"); fin_paso=${fin_paso%%:*}
[[ -n $ini_paso && -n $fin_paso ]] || { echo "FALLO: install.sh ya no tiene el paso de SDDM donde se busca"; exit 1; }
R=$T/raiz
{ sed -n "${ini_paso},$((fin_paso - 1))p" "$RAIZ/install.sh"; echo fi; } |
    sed -e "s|/etc/sddm|$R/etc/sddm|g" -e "s|/usr/|$R/usr/|g" > "$SDDM"
bash -n "$SDDM" || { echo "FALLO: el paso de SDDM ya no se puede extraer entero"; exit 1; }
falso sudo '"$@"'
falso sddm ':'
DROPIN=$R/etc/sddm.conf.d/zz-gigishell.conf
TEMA_INSTALADO=$R/usr/share/sddm/themes/gigishell
montar_sddm() {   # [sin_sesion]
    rm -rf "${R:?}"; mkdir -p "$R/etc/sddm.conf.d" "$R/usr/share/wayland-sessions" "$R/usr/lib/qt6/qml/QtQuick/VirtualKeyboard"
    [[ ${1:-} == sin_sesion ]] || : > "$R/usr/share/wayland-sessions/hyprland.desktop"
}
paso_sddm() {   # [asignaciones]
    guion "sudo_prime() { :; }
servicio_ve_archivo() { [[ \$1 == sddm && \$2 -ef '$DROPIN' ]]; }
SDDM_DESTINO='$DROPIN'
GIGISHELL='$RAIZ'; SDDM_AUTOLOGIN=1 SDDM_AUTOLOGIN_EXPLICITO=0; ${1:-:}
source '$SDDM'"
    igual "el paso termina bien" 0 "$rc"
}
clave() { sed -n "s/^$1=//p" "$DROPIN"; }
yo=$(id -un)

montar_sddm
paso_sddm
igual "instalación limpia: entra sola en Hyprland" "$yo hyprland.desktop gigishell qtvirtualkeyboard" \
    "$(clave User) $(clave Session) $(clave Current) $(clave InputMethod)"
no_contiene "no queda ningún hueco de la plantilla sin rellenar" '__GIGISHELL' "$(cat "$DROPIN")"
for f in Main.qml metadata.desktop theme.conf Backgrounds/jake_the_dog.mp4 Components/LoginForm.qml; do
    cmp -s "$RAIZ/system/sddm/tema/$f" "$TEMA_INSTALADO/$f" || fallo "el tema instalado no es el del repo: $f"
done
[[ -f $R/usr/share/fonts/gigishell/Thunderman.ttf ]] || fallo "falta la fuente del tema en el sistema"

# Apagado desde Ajustes (User vacío): reinstalar no lo vuelve a encender.
sed -i 's/^User=.*/User=/' "$DROPIN"
echo sobra > "$TEMA_INSTALADO/viejo.qml"
paso_sddm
igual "reinstalar respeta el inicio automático apagado" "" "$(clave User)"
[[ ! -e $TEMA_INSTALADO/viejo.qml ]] || fallo "un fichero que el tema ya no trae se queda instalado"
contiene "y lo dice" 'Conservo el inicio automático' "$SALIDA"
paso_sddm 'SDDM_AUTOLOGIN_EXPLICITO=1'
igual "pedido a las claras, manda la variable" "$yo" "$(clave User)"
paso_sddm 'SDDM_AUTOLOGIN=0 SDDM_AUTOLOGIN_EXPLICITO=1'
igual "y también para apagarlo" "" "$(clave User)"

montar_sddm sin_sesion
rm -rf "${R:?}/usr/lib/qt6"
paso_sddm
igual "sin sesión ni teclado en pantalla, no se inventan" "  " "$(clave User) $(clave Session) $(clave InputMethod)"

montar_sddm
printf '[Autologin]\nUser=otro\n' > "$R/etc/sddm.conf"
for viejo in 99-gigios zz-gigios; do printf '[Autologin]\nUser=\n' > "$R/etc/sddm.conf.d/$viejo.conf"; done
paso_sddm
contiene "/etc/sddm.conf pisa lo nuestro: se avisa" 'fija User=otro' "$SALIDA"
igual "los nombres antiguos se retiran" zz-gigishell.conf "$(ls "$R/etc/sddm.conf.d")"
igual "conservando lo que decía el anterior" "" "$(clave User)"

# ── Final de la instalación ──
guion 'CLAMAV_ESTADO=descargando PKGFILE_PID= CLAMAV_PID=
false & PKGFILE_PID=$!
false & CLAMAV_PID=$!
esperar_descargas_de_fondo
echo "$CLAMAV_ESTADO ${#DEGRADED[@]} [$PKGFILE_PID$CLAMAV_PID]"'
contiene "descargas fallidas: se apuntan y no abortan" '^fallida 2 \[\]$' "$SALIDA"
guion 'CLAMAV_ESTADO=descargando PKGFILE_PID=
true & CLAMAV_PID=$!
esperar_descargas_de_fondo; echo "$CLAMAV_ESTADO ${#DEGRADED[@]}"'
contiene "firmas bajadas" '^descargada 0$' "$SALIDA"
guion 'resumen_degradado; echo fin'
igual "sin nada pendiente, el resumen calla" fin "$SALIDA"
guion 'PAQUETES_FALLIDOS=(uno dos) DEGRADED=("sin firmas") AYUDANTE_AUR=paru; resumen_degradado'
contiene "orden de reintento" 'paru -S --needed uno dos' "$SALIDA"
contiene "y los avisos" 'sin firmas' "$SALIDA"
fin
