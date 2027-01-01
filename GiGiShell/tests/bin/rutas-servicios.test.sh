#!/usr/bin/env bash
source "$(dirname "$(readlink -f "$0")")/../hypr/scripts/_aislado.sh"
source "$RAIZ/bin/rutas-servicios.sh"

warn() { printf '%s\n' "$*" >&2; }
R="$T/raiz"
mkdir -p "$R/etc/systemd/logind.conf.d" "$R/usr/local/lib/systemd/logind.conf.d" \
    "$R/run/systemd/logind.conf.d" "$R/etc/sddm.conf.d" "$R/config alternativa"
ln -s "$R/etc/sddm.conf.d" "$R/acceso sddm"

if directorio_administrado /tmp; then fallo "no admite un directorio modificable por otros"; fi
# La raíz de pruebas pertenece al usuario que ejecuta la suite.
directorio_administrado() { [[ "$1" == "$R/"* && "$1" != "$R/inseguro" ]]; }
directorios_servicio() {
    case "$1" in
        logind) printf '%s\n' "$R/etc/systemd/logind.conf.d" "$R/run/systemd/logind.conf.d" "$R/usr/local/lib/systemd/logind.conf.d" ;;
        sddm) printf '%s\n' "$R/etc/sddm.conf.d" ;;
        kde|mime) printf '%s\n' "${directorios_config_xdg[@]}" ;;
        sudoers) printf '%s\n' "${directorios_sudoers[@]}" ;;
    esac
}
nombre=99-gigishell-powerkey.conf
normal="$R/etc/systemd/logind.conf.d/$nombre"
alternativa="$R/usr/local/lib/systemd/logind.conf.d/$nombre"
igual "logind usa el destino por defecto" "$normal" "$(destino_servicio logind "$nombre")"
igual "logind admite su directorio local alternativo" "$alternativa" \
    "$(destino_servicio logind "$nombre" "${alternativa%/*}")"
igual "respeta la ruta pedida aunque el servicio no la consulte" "$R/no consultado/$nombre" \
    "$(destino_servicio logind "$nombre" "$R/no consultado")"
cp "$RAIZ/system/logind.conf.d/$nombre" "$alternativa"
igual "y aunque haya otra copia activa" "$R/no consultado/$nombre" \
    "$(destino_servicio logind "$nombre" "$R/no consultado")"
for mala in "$R/inseguro" relativa /run/gigishell /; do
    if salida="$(destino_servicio logind "$nombre" "$mala" 2>/dev/null)"; then fallo "rechaza $mala"; fi
    igual "$mala no vuelve a la detección" "" "$salida"
done
mkdir -p "$R/con enlace"; ln -s /dev/null "$R/con enlace/$nombre"
if destino_servicio logind "$nombre" "$R/con enlace" >/dev/null 2>&1; then fallo "no escribe a través de un enlace"; fi
igual "la actualización detecta la selección anterior" "$alternativa" "$(destino_servicio logind "$nombre")"
ln -s /dev/null "$normal"
if destino_servicio logind "$nombre" > /dev/null; then fallo "respeta la máscara de logind"; fi
rm -- "$normal"
igual "SDDM acepta un alias del directorio que lee" "$R/etc/sddm.conf.d/zz-gigishell.conf" \
    "$(destino_servicio sddm zz-gigishell.conf "$(realpath -m -- "$R/acceso sddm")")"

export XDG_CONFIG_DIRS="$R/inseguro:$R/config alternativa"
source "$RAIZ/bin/config-xdg.sh"
base="$R/config alternativa/mimeapps.list"
igual "MIME encuentra una ruta XDG alternativa administrada" "$base" "$(destino_servicio mime mimeapps.list)"
cp "$RAIZ/mimeapps.list" "$base"
servicio_ve_archivo mime "$base" || fallo "MIME ve la base instalada"

if command -v systemd-analyze >/dev/null; then
    printf '[Login]\n' > "$R/etc/systemd/logind.conf"
    systemd-analyze() {
        command systemd-analyze --root="$R" "$@"
    }
    logind_lee_powerkey "$alternativa" || fallo "systemd analiza el drop-in bajo /usr/local/lib"
    printf '[Login]\nHandlePowerKey=poweroff\n' > "$R/etc/systemd/logind.conf.d/zz-otro.conf"
    if logind_lee_powerkey "$alternativa"; then fallo "logind detecta una configuración posterior"; fi
    mkdir -p "$R/usr/local/lib/modules-load.d"
    modulos="$R/usr/local/lib/modules-load.d/i2c-dev.conf"
    cp "$RAIZ/system/modules-load.d/i2c-dev.conf" "$modulos"
    modulos_lee_i2c_dev "$modulos" || fallo "systemd lee i2c-dev desde el directorio alternativo"
fi

if command -v udevadm >/dev/null && udevadm verify --help >/dev/null 2>&1; then
    mkdir -p "$R/usr/local/lib/udev/rules.d"
    reglas="$R/usr/local/lib/udev/rules.d/99-gigishell-usb-writeback.rules"
    cp "$RAIZ/system/udev/99-gigishell-usb-writeback.rules" "$reglas"
    salida="$(SYSTEMD_LOG_LEVEL=debug udevadm verify --root "$R" 2>&1)" || fallo "udev valida la ruta alternativa"
    [[ "$salida" == *"$reglas"* ]] || fallo "udev encuentra la regla en el directorio alternativo"
fi

como_root_servicio() { printf '/etc/sudoers: parsed OK\n'; echo '/etc/sudoers.d/otro: bad permissions' >&2; return 1; }
igual "un sudoers ajeno con malos permisos no oculta los válidos" /etc/sudoers "$(sudoers_archivos_activos 2>/dev/null)"
como_root_servicio() { return 1; }
if sudoers_archivos_activos; then fallo "con la política rota no hay archivos válidos"; fi

mkdir -p "$R/política adicional"
printf '@includedir "%s" # administrada\n' "$R/política adicional" > "$R/sudoers"
sudoers_archivos_activos() { printf '%s\n' "$R/sudoers"; }
como_root_servicio() { "$@"; }
mapfile -t directorios_sudoers < <(sudoers_buscar_directorios)
igual "sudoers detecta un includedir absoluto con espacios" "$R/política adicional/gigishell-prueba" \
    "$(destino_servicio sudoers gigishell-prueba)"
fin
