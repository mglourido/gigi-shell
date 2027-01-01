#!/usr/bin/env bash
# Instalador de archivos de configuración y GiGiShell para Arch Linux/CachyOS.
# Instala GiGiShell y sus archivos de configuración en Arch Linux o CachyOS, o recupera
# una instalación existente. Respalda los conflictos y crea los enlaces simbólicos.
#
# Uso:
#   curl -sSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | bash
#   bash install.sh --actualizar                      # pone al día un equipo ya instalado, sin preguntas
#   bash install.sh --solo-paquetes                   # solo dependencias
#   bash install.sh --sin-paquetes                    # instalación completa sin gestionar paquetes
#   curl -sSL <url> | bash -s -- --sin-paquetes
#   curl -sSL <url> | GIGISHELL_BRANCH=<rama> bash     # otra rama del repositorio (no por equipo: para eso están *_PROFILE)
#   curl -sSL <url> | KITTY_PROFILE=desktop bash      # forzar perfil de Kitty
#   curl -sSL <url> | FIREFOX_PROFILE=desktop bash    # forzar perfil de Firefox
#   curl -sSL <url> | SDDM_AUTOLOGIN=0 bash           # SDDM pide contraseña en vez de entrar solo
#
# Opciones: --actualizar, --solo-paquetes y --sin-paquetes (--actualizar y --sin-paquetes se pueden
# juntar). Sin opciones se ejecuta la instalación completa; si GiGiShell ya está instalado y hay
# terminal, antes pregunta si actualizar o reinstalar.
#
# ACTUALIZAR: conserva todas las elecciones anteriores sin preguntar por ellas, no toca la
#          hibernación y solo compila y prueba los binarios Rust pendientes (bin/rust-al-dia.sh).
#
# Variables:
#   GIGISHELL_REPO   URL del repositorio (por defecto, HTTPS público)
#   GIGISHELL_BRANCH rama a instalar (por defecto: main)
#   KITTY_PROFILE    auto, laptop, desktop o conservar
#   FIREFOX_PROFILE  auto, laptop, desktop o conservar
#   INSTALL_HIBERNATION 1 prepara hibernación (por defecto: 0; también se pregunta)
#   RUST_NATIVO      1 compila los binarios Rust para la CPU de este equipo
#                    (target-cpu=native), 0 genéricos; sin ella se pregunta
#   TLP_SELECCION   auto, si o no (por defecto: auto)
#   CURSOR_THEME     tema del puntero al que añadir la parte de hyprcursor
#   SDDM_AUTOLOGIN   1 inicia sesión automáticamente en Hyprland (valor predeterminado);
#                    0 muestra la pantalla de inicio. En instalaciones nuevas vale 1;
#                    si ya existe nuestra configuración, conserva Ajustes > Cuenta > Inicio de sesión.
#   ASSUME_YES       1 confirma pacman y omite la revisión de PKGBUILD de paru/yay; sin ella se pregunta
#
# PREGUNTAS: todas, y la contraseña de sudo, van al principio, antes de cambiar nada. Una pregunta
#          nueva va en ese bloque, nunca en mitad de un paso.
# PAQUETES: exige yay o paru (si falta, pregunta cuál y lo instala). Sincroniza, actualiza e
#          instala las dependencias en UNA transacción `-Syu --needed`.
# DESCARGAS: pkgfile y las firmas de ClamAV se descargan en segundo plano.
# REPETICIÓN: puedes volver a ejecutar el instalador; los fallos recuperables se resumen al final.
set -euo pipefail

REPO_URL="${GIGISHELL_REPO:-https://github.com/mglourido/gigi-shell.git}"
BRANCH="${GIGISHELL_BRANCH:-main}"
# El repo bare vive fuera de la raíz de $HOME y se maneja con `gigishell <orden git>`, no con el
# `~/.dotfiles` + `dotfiles` de siempre: ese nombre es el que usa casi cualquiera para SU
# propio bare. GiGiShell es un repo git más en la cuenta del usuario, no «los dotfiles».
DOTGIT="$HOME/.local/share/gigishell/repo.git"
# GiGiShell vive en $HOME dentro del repositorio bare desplegado allí.
GIGISHELL="$HOME/GiGiShell"
# El instalador puede venir por curl y aún no disponer de bin/config-xdg.sh.
ruta_gpu_perfil() {
  local config="${XDG_CONFIG_HOME:-}"
  [[ "$config" == /* ]] || config="$HOME/.config"
  printf '%s/gigishell/gpu-perfil\n' "${config%/}"
}

GPU_PERFIL="$(ruta_gpu_perfil)"
BACKUP_BASE="$HOME/.gigishell-backup-$(date +%Y%m%d-%H%M%S)"
BACKUP="$BACKUP_BASE"
BACKUP_RESERVADO=0
MODO_INSTALACION=completa
ACTUALIZAR=0
KITTY_PROFILE_EXPLICITO=0; [[ -n "${KITTY_PROFILE:-}" ]] && KITTY_PROFILE_EXPLICITO=1
FIREFOX_PROFILE_EXPLICITO=0; [[ -n "${FIREFOX_PROFILE:-}" ]] && FIREFOX_PROFILE_EXPLICITO=1
KITTY_PROFILE="${KITTY_PROFILE:-auto}"
FIREFOX_PROFILE="${FIREFOX_PROFILE:-auto}"
INSTALL_HIBERNATION="${INSTALL_HIBERNATION:-0}"
RUST_NATIVO="${RUST_NATIVO:-}"
TLP_SELECCION="${TLP_SELECCION:-auto}"
# Un tema PEDIDO (CURSOR_THEME= en el entorno) que no esté instalado es un
# error que hay que indicar; el tema predeterminado que no esté es solo un paquete opcional
# ausente, y ahí el paso cae a otro tema en vez de fallar. Sin esta distinción las dos
# situaciones daban el mismo aviso, que era el que confundía. Se mira ANTES de aplicar
# el valor por defecto, que es lo que hace distinguibles los dos casos.
CURSOR_THEME_EXPLICITO=0
[ -n "${CURSOR_THEME:-}" ] && CURSOR_THEME_EXPLICITO=1
CURSOR_THEME="${CURSOR_THEME:-Bibata-Modern-Ice}"
ASSUME_YES="${ASSUME_YES:-0}"
# Se recuerda si la variable venía PUESTA antes de darle valor: sin eso no hay forma
# de distinguir «quiero autologin» de «no dije nada», y el paso `sddm` reescribiría en
# cada reinstalación una decisión que el usuario puede haber cambiado desde
# Ajustes > Cuenta > Inicio de sesión (que escribe la misma clave). Ver el paso `sddm`.
SDDM_AUTOLOGIN_EXPLICITO=0; [ -n "${SDDM_AUTOLOGIN+x}" ] && SDDM_AUTOLOGIN_EXPLICITO=1
SDDM_AUTOLOGIN="${SDDM_AUTOLOGIN:-1}"

gigishell() { git --git-dir="$DOTGIT" --work-tree="$HOME" "$@"; }
info() { printf '\033[1;36m::\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

# Reserva la carpeta con mkdir atómico: dos ejecuciones en el mismo segundo no
# compartirán destino ni podrán sobrescribir las copias de seguridad anteriores.
reservar_backup() {
  (( BACKUP_RESERVADO )) && return 0
  local candidato="$BACKUP_BASE" sufijo=0
  while ! mkdir -- "$candidato" 2>/dev/null; do
    [[ -e "$candidato" || -L "$candidato" ]] || die "No pude crear la carpeta de copias de seguridad: $candidato"
    sufijo=$((sufijo + 1))
    candidato="$BACKUP_BASE-$sufijo"
  done
  BACKUP="$candidato"
  BACKUP_RESERVADO=1
}

# Todo aviso queda anotado, no solo impreso. En una instalación larga los avisos se
# pierden entre cientos de líneas de pacman, y el resultado es la peor variante posible:
# una instalación incompleta que parece correcta porque terminó con "completa". El
# resumen final los repite juntos y decide el código de salida.
DEGRADED=()
warn() {
  printf '\033[1;33m!!\033[0m %s\n' "$*"
  DEGRADED+=("$*")
}

for opcion in "$@"; do
  case "$opcion" in
    --actualizar) ACTUALIZAR=1 ;;
    --solo-paquetes|--sin-paquetes)
      [[ "$MODO_INSTALACION" == completa ]] || die "Elige solo una: --solo-paquetes o --sin-paquetes."
      MODO_INSTALACION="${opcion#--}" ;;
    *) die "Opción desconocida: '$opcion'. Usa --actualizar, --solo-paquetes o --sin-paquetes." ;;
  esac
done
if (( ACTUALIZAR )) && [[ "$MODO_INSTALACION" == solo-paquetes ]]; then
  die "--actualizar no se puede juntar con --solo-paquetes."
fi

# `curl | bash` no tiene stdin utilizable, así que cualquier orden interactiva (pacman
# preguntando por un proveedor, chsh pidiendo la contraseña) lee del pipe y se come el
# resto del script. Con ASSUME_YES=1 no hace falta terminal: nada pregunta.
# Se abre de verdad: sin terminal, /dev/tty sigue existiendo y siendo legible por permisos.
INTERACTIVE=0
if { : </dev/tty; } 2>/dev/null; then INTERACTIVE=1; fi

run_interactive() {
  if ((INTERACTIVE)); then
    "$@" </dev/tty
  else
    ((ASSUME_YES)) \
      || die "Necesito una terminal interactiva. Descarga install.sh y ejecútalo con bash, o vuelve a iniciarlo con ASSUME_YES=1."
    "$@" </dev/null
  fi
}

preguntar_si_no() {
  local pregunta="$1" predeterminado="$2" respuesta
  if (( ! INTERACTIVE )); then
    [[ "$predeterminado" == si ]]
    return
  fi
  if [[ "$predeterminado" == si ]]; then
    read -r -p "$pregunta [S/n] " respuesta </dev/tty || respuesta=
    [[ -z "$respuesta" || "$respuesta" =~ ^([sS]|si|SI|Sí|sí)$ ]]
  else
    read -r -p "$pregunta [s/N] " respuesta </dev/tty || respuesta=
    [[ "$respuesta" =~ ^([sS]|si|SI|Sí|sí)$ ]]
  fi
}

# Elecciones de configuración. Al actualizar no se preguntan: vale el valor predeterminado, que en
# cada una es lo que se eligió la vez anterior (o no tocar nada).
preguntar_eleccion() {
  if (( ACTUALIZAR )); then [[ "$2" == si ]]; return; fi
  preguntar_si_no "$@"
}

preguntar_rutas_servicios() {
  local servicio etiqueta pedido
  preguntar_si_no "¿Personalizar las rutas de configuración por servicio?" no || return 0
  for servicio in kde mime udev modulos logind sddm sudoers; do
    case "$servicio" in
      kde) etiqueta='KDE (kdeglobals)' ;;
      mime) etiqueta='asociaciones de archivos (mimeapps.list)' ;;
      udev) etiqueta='udev (regla USB)' ;;
      modulos) etiqueta='systemd-modules-load (i2c-dev)' ;;
      logind) etiqueta='systemd-logind (botón de encendido)' ;;
      sddm) etiqueta=SDDM ;;
      sudoers) etiqueta=sudoers ;;
    esac
    read -r -p "Directorio de $etiqueta [Intro: sin cambios, «auto»: detectar]: " pedido </dev/tty || return 0
    case "$pedido" in
      '') ;;
      auto) RUTAS_PEDIDAS[$servicio]= ;;
      *[[:cntrl:]]*) warn "$etiqueta: la ruta tiene caracteres no válidos (¿una flecha?); lo dejo sin cambios." ;;
      /*) RUTAS_PEDIDAS[$servicio]="$(realpath -ms -- "$pedido")" ;;
      *) warn "$etiqueta: se requiere una ruta absoluta; lo dejo sin cambios." ;;
    esac
  done
}

# Guarda lo respondido, que Ajustes > Sistema enseña después, y completa RUTAS_PEDIDAS con lo ya
# guardado. Va después de los paquetes porque necesita jq.
cargar_rutas_servicios() {
  local servicio
  if ! command -v jq >/dev/null 2>&1; then
    [[ ! -e "$(fichero_rutas_servicios)" ]] || warn "Falta jq: no puedo leer las rutas de servicio guardadas."
    return 0
  fi
  for servicio in kde mime udev modulos logind sddm sudoers; do
    if [[ -v "RUTAS_PEDIDAS[$servicio]" ]]; then
      guardar_ruta_servicio "$servicio" "${RUTAS_PEDIDAS[$servicio]}" 2>/dev/null \
        || warn "No pude guardar la ruta de $servicio; solo vale para esta instalación."
    else
      RUTAS_PEDIDAS[$servicio]="$(ruta_guardada_servicio "$servicio")"
    fi
  done
}

avisar_ruta_no_leida() { warn "$1: instalado en $2, pero el servicio no lee esa ruta todavía."; }

elegir_ananicy_ags() {
  local preferencia="$1" anterior=si aviso=" (se instala el paquete si no está instalado)"
  # Al actualizar no se pregunta, así que sin elección previa no se activa nada.
  (( ACTUALIZAR )) && [[ ! -r "$preferencia" ]] && return 0
  if [[ "$MODO_INSTALACION" == sin-paquetes ]]; then
    if ! systemctl is-active --quiet ananicy-cpp.service 2>/dev/null &&
       ! systemctl is-enabled --quiet ananicy-cpp.service 2>/dev/null; then
      return 0
    fi
    aviso=
  fi
  [[ -r "$preferencia" && "$(<"$preferencia")" == no ]] && anterior=no
  if preguntar_eleccion "¿Quieres dar prioridad al panel de GiGiShell con Ananicy cuando la CPU esté saturada?$aviso" "$anterior"; then
    printf 'si\n'
  else
    printf 'no\n'
  fi
}

perfil_actual() {
  local selector="$1" destino
  [[ -L "$selector" ]] || return 1
  destino="$(readlink -e "$selector" 2>/dev/null)" || return 1
  case "${destino##*/}" in
    *laptop*) printf 'laptop\n' ;;
    *desktop*) printf 'desktop\n' ;;
    *) return 1 ;;
  esac
}

elegir_perfil() {
  local aplicacion="$1" actual="$2" respuesta
  if (( ACTUALIZAR || ! INTERACTIVE )); then
    [[ -n "$actual" ]] && printf 'conservar\n' || printf 'auto\n'
    return
  fi
  if [[ -n "$actual" ]]; then
    printf 'Perfil actual de %s: %s. Elige [1] conservar, [2] auto, [3] laptop, [4] desktop (Intro conserva): ' "$aplicacion" "$actual" >/dev/tty
  else
    printf 'Elige el perfil de %s: [1] auto, [2] laptop, [3] desktop (Intro usa auto): ' "$aplicacion" >/dev/tty
  fi
  read -r respuesta </dev/tty || respuesta=
  if [[ -n "$actual" ]]; then
    case "$respuesta" in
      ''|1) printf 'conservar\n' ;;
      2) printf 'auto\n' ;;
      3) printf 'laptop\n' ;;
      4) printf 'desktop\n' ;;
      *) die "Opción de perfil no válida para $aplicacion." ;;
    esac
  else
    case "$respuesta" in
      ''|1) printf 'auto\n' ;;
      2) printf 'laptop\n' ;;
      3) printf 'desktop\n' ;;
      *) die "Opción de perfil no válida para $aplicacion." ;;
    esac
  fi
}

# Instalado = hay repo y los enlaces llegaron a crearse. Lo que una instalación a medias dejara
# pendiente después de eso también lo completa una actualización.
ya_instalado() {
  local config="${XDG_CONFIG_HOME:-$HOME/.config}" ags
  [[ "$config" == /* ]] || config="$HOME/.config"
  [[ -f "$DOTGIT/HEAD" && -f "$GIGISHELL/ags/app.ts" ]] || return 1
  ags="$(readlink -e "$GIGISHELL/ags")"
  [[ "$(readlink -e "$config/ags")" == "$ags" || "$(readlink -e "$HOME/.config/ags")" == "$ags" ]]
}

# Ejecutado desde el disco, este script es el de la versión INSTALADA y no conoce los pasos que
# añada la nueva. Si en origin hay otro, se sigue con ese. No se cambia si la copia local tiene
# ediciones o commits sin subir: quien desarrolla el instalador quiere probar el suyo.
relanzar_instalador_nuevo() {
  local propio="${BASH_SOURCE[0]:-}" ruta=GiGiShell/install.sh hash nuevo
  local -a opciones=(--actualizar)
  [[ -f "$propio" ]] && command -v git >/dev/null 2>&1 || return 0
  info "Buscando actualizaciones ..."
  gigishell fetch --prune origin "+refs/heads/*:refs/remotes/origin/*" \
    || die "Falló la actualización desde origin. Comprueba la conexión y vuelve a ejecutar el instalador."
  hash="$(git hash-object --no-filters "$propio")" || return 0
  [[ "$hash" == "$(gigishell rev-parse --verify --quiet "HEAD:$ruta")" ]] || return 0
  gigishell merge-base --is-ancestor HEAD "origin/$BRANCH" 2>/dev/null || return 0
  [[ "$hash" != "$(gigishell rev-parse --verify --quiet "origin/$BRANCH:$ruta")" ]] || return 0
  nuevo="$(gigishell show "origin/$BRANCH:$ruta")" && [[ -n "$nuevo" ]] || return 0
  [[ "$MODO_INSTALACION" == sin-paquetes ]] && opciones+=(--sin-paquetes)
  info "El instalador ha cambiado; sigo con la versión nueva."
  exec bash <(printf '%s\n' "$nuevo") "${opciones[@]}"
}

if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  if ! ya_instalado; then
    (( ! ACTUALIZAR )) || info "GiGiShell no está instalado; hago la instalación normal."
    ACTUALIZAR=0
  elif (( ! ACTUALIZAR && INTERACTIVE )); then
    printf '%s\n' "GiGiShell ya está instalado. ¿Qué quieres hacer?" \
      "  [1] Actualizar: solo lo que ha cambiado, conservando tus elecciones" \
      "  [2] Reinstalación completa: repite todos los pasos y preguntas (no borra tus ajustes)" >/dev/tty
    read -r -p "Elige 1 o 2 (Intro actualiza): " respuesta </dev/tty || respuesta=
    case "$respuesta" in
      ''|1) ACTUALIZAR=1 ;;
      2) ;;
      *) die "Respuesta no válida: '$respuesta'. Vuelve a ejecutar el instalador y elige 1 o 2." ;;
    esac
  fi
  if (( ACTUALIZAR )); then relanzar_instalador_nuevo; fi
fi

# En una reinstalación, conservar por defecto la elección local que ya está activa.
# Una instalación nueva sigue usando `auto`; KITTY_PROFILE/FIREFOX_PROFILE permiten forzarla.
if [[ "$MODO_INSTALACION" != solo-paquetes ]] && (( ! KITTY_PROFILE_EXPLICITO )); then
  perfil_guardado="$(perfil_actual "${KITTY_CONFIG_DIRECTORY:-${XDG_CONFIG_HOME:-$HOME/.config}/kitty}/active-profile.conf" || true)"
  KITTY_PROFILE="$(elegir_perfil Kitty "$perfil_guardado")"
fi
if [[ "$MODO_INSTALACION" != solo-paquetes ]] && (( ! FIREFOX_PROFILE_EXPLICITO )); then
  perfil_guardado="$(perfil_actual "${FIREFOX_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/firefox}/active-profile.js" || true)"
  FIREFOX_PROFILE="$(elegir_perfil Firefox "$perfil_guardado")"
fi

# La hibernación crea un swapfile de varios GiB y modifica el arranque; solo se prepara
# con consentimiento explícito. Si se rechaza en una instalación existente, se conserva
# cualquier preparación previa sin tocarla.
if [[ "$MODO_INSTALACION" != solo-paquetes && "$INSTALL_HIBERNATION" == 0 ]]; then
  if preguntar_eleccion "¿Quieres preparar la hibernación? (crea swapfile y modifica GRUB)" no; then
    INSTALL_HIBERNATION=1
  else
    info "Hibernación omitida; no se modifica la configuración que ya pudiera existir."
  fi
fi

# Fondos de Wallpapers/. Sin ellos queda hypr/fondo-predeterminado.jpg, que
# está fuera de esa carpeta. La elección vive en info/sparse-checkout del repo bare. Lo
# que ya haya en la carpeta no se toca con ninguna respuesta (ver CARPETAS_IMAGENES en el paso 2).
SPARSE="$DOTGIT/info/sparse-checkout"
FONDOS=1
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  fondos_previo=si
  grep -qs '^!/GiGiShell/Wallpapers/' "$SPARSE" && fondos_previo=no
  preguntar_eleccion "¿Quieres instalar los fondos de pantalla? (los que ya tengas se conservan)" \
    "$fondos_previo" || FONDOS=0
fi

# Imágenes que fastfetch enseña al azar como logo. Sin ninguna, pinta el logo ASCII de la
# distribución. Mismo trato que los fondos: elección en el sparse-checkout y lo que haya no se toca.
FASTFETCH_IMAGENES=1
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  fastfetch_previo=si
  grep -qs '^!/\.config/fastfetch/images/' "$SPARSE" && fastfetch_previo=no
  preguntar_eleccion "¿Quieres instalar las imágenes de fastfetch? (las que ya tengas se conservan)" \
    "$fastfetch_previo" || FASTFETCH_IMAGENES=0
fi

# El modo de desarrollo añade herramientas, ~/.github/, GiGiShell/tests/ y el alias
# `gigishell`. La elección vive en el mismo sparse-checkout; bash, zsh y fish definen el
# alias solo si existe tests/ejecutar.sh. De fábrica no; si los tests ya están, sí. Se mira el
# fichero y no la carpeta: un __pycache__ olvidado la mantendría viva.
DESARROLLO=0
desarrollo_previo=no
[[ -f "$GIGISHELL/tests/ejecutar.sh" ]] && desarrollo_previo=si
if [[ "$MODO_INSTALACION" == solo-paquetes ]]; then
  [[ "$desarrollo_previo" == no ]] || DESARROLLO=1
elif preguntar_eleccion "¿Vas a desarrollar GiGiShell? (añade herramientas de desarrollo, los tests, ~/.github y la orden 'gigishell')" "$desarrollo_previo"; then
  DESARROLLO=1
fi

# Rust solo hace falta para compilar. Quien desarrolla lo conserva y no se le pregunta; tampoco si
# viene de un paquete del sistema, que no lo puso este instalador. No se guarda la elección: si
# ahora no hay Rust se propone borrarlo (así, tras haberlo borrado, actualizar lo baja solo si hay
# algo que compilar y lo vuelve a quitar), y uno que ya estuviera nunca se borra sin un «sí».
BORRAR_RUST=0
if [[ "$MODO_INSTALACION" != solo-paquetes ]] && (( ! DESARROLLO )); then
  if [[ -x "$HOME/.cargo/bin/rustup" ]]; then
    preguntar_eleccion "¿Borrar Rust y cargo tras compilar los binarios? (ya los tenías: se borran también tus toolchains y los programas instalados con cargo)" no \
      && BORRAR_RUST=1
  elif ! command -v cargo >/dev/null 2>&1 && ! command -v rustup >/dev/null 2>&1; then
    preguntar_eleccion "¿Borrar Rust y cargo tras compilar los binarios? (libera espacio; se vuelven a descargar cuando una actualización los necesite)" si \
      && BORRAR_RUST=1
  fi
fi

# Documentación de GiGiShell/docs/: el shell no la usa. Misma elección en el sparse-checkout.
DOCS=1
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  docs_previo=si
  grep -qs '^!/GiGiShell/docs/' "$SPARSE" && docs_previo=no
  preguntar_eleccion "¿Quieres instalar la documentación? (carpeta docs/)" "$docs_previo" || DOCS=0
fi

# Binarios Rust optimizados para ESTA CPU (-C target-cpu=native). El instalador compila
# en el equipo donde se usa, así que no hace falta que los binarios corran en otro. La
# elección se guarda en compilacion-rust.conf (único escritor: este paso) porque la leen
# también los `<crate>/instalar.sh` sueltos; qué se aplica, en bin/rust-optimizacion.sh.
# Sin respuesta (curl | bash sin terminal) se conserva la elección anterior, y si no hay,
# se compila genérico como siempre.
RUST_CONF="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/compilacion-rust.conf"
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  rust_nativo_previo="$(sed -n 's/^nativo=//p' "$RUST_CONF" 2>/dev/null | tail -n1 || true)"
  if [[ -z "$RUST_NATIVO" ]]; then
    if preguntar_eleccion "¿Crear binarios optimizados para la CPU de este equipo? (no funcionarán en otro PC)" \
        "$([[ "$rust_nativo_previo" == 1 ]] && echo si || echo no)"; then
      RUST_NATIVO=1
    else
      RUST_NATIVO=0
    fi
  fi
  case "$RUST_NATIVO" in 0|1) ;; *) die "RUST_NATIVO debe valer 0 o 1; recibido: '$RUST_NATIVO'." ;; esac
fi

# Tests: los de cada binario Rust antes de instalarlo y, si se desarrolla, también los de tests/ al
# final. Se guarda en el mismo fichero, y solo el «no»: una línea nueva en los equipos que ya lo
# tienen cambiaría su fecha y recompilaría todo.
EJECUTAR_TESTS=1
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  tests_previo=si
  grep -qsx 'tests=0' "$RUST_CONF" && tests_previo=no
  preguntar_eleccion "¿Ejecutar los tests? (comprueban los binarios antes de instalarlos; sin ellos tarda menos)" \
    "$tests_previo" || EJECUTAR_TESTS=0
fi

ANANICY_AGS_CONF="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/ananicy-ags"
ANANICY_AGS=
if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  ANANICY_AGS="$(elegir_ananicy_ags "$ANANICY_AGS_CONF")"
fi

case "$ASSUME_YES" in 0|1) ;; *) die "ASSUME_YES debe valer 0 o 1; recibido: '$ASSUME_YES'." ;; esac
case "$SDDM_AUTOLOGIN" in 0|1) ;; *) die "SDDM_AUTOLOGIN debe valer 1 (entrar solo) o 0 (pedir contraseña); recibido: '$SDDM_AUTOLOGIN'." ;; esac
case "$KITTY_PROFILE" in
  auto|laptop|desktop|conservar) ;;
  *) die "KITTY_PROFILE debe ser auto, laptop, desktop o conservar; recibido: '$KITTY_PROFILE'." ;;
esac
case "$FIREFOX_PROFILE" in
  auto|laptop|desktop|conservar) ;;
  *) die "FIREFOX_PROFILE debe ser auto, laptop, desktop o conservar; recibido: '$FIREFOX_PROFILE'." ;;
esac
case "$INSTALL_HIBERNATION" in 0|1) ;; *) die "INSTALL_HIBERNATION debe valer 0 o 1." ;; esac
case "$TLP_SELECCION" in auto|si|no) ;; *) die "TLP_SELECCION debe ser auto, si o no." ;; esac
(( EUID != 0 )) || die "No ejecutes este instalador como root; usa tu usuario normal (sudo se pedirá cuando haga falta)."

# Una batería del sistema es lo que distingue un portátil: los periféricos (ratones, mandos)
# también publican type=Battery, pero con scope=Device. Aquí decide si se instala TLP. Es el
# criterio de hypr/scripts/lib/bateria.sh, copiado porque esto corre antes de clonar el repo.
tiene_bateria() {
  local type_file type supply scope
  for type_file in /sys/class/power_supply/*/type; do
    [[ -r "$type_file" ]] || continue
    IFS= read -r type < "$type_file" || continue
    [[ "$type" == Battery ]] || continue
    supply="${type_file%/type}"
    if [[ -r "$supply/scope" ]]; then
      IFS= read -r scope < "$supply/scope" || continue
      [[ "$scope" == Device ]] && continue
    fi
    [[ -r "$supply/present" && "$(<"$supply/present")" != 1 ]] && continue
    return 0
  done
  return 1
}

# En portátiles se mantiene TLP salvo que ya haya otro gestor activo. En ese caso se
# pregunta antes de detenerlo; sin terminal, el valor seguro es conservar el gestor actual.
TLP_HABILITADO=0
gestor_energia_activo=0
if tiene_bateria; then
    for unidad_energia in power-profiles-daemon.service tuned.service auto-cpufreq.service; do
      if systemctl is-enabled --quiet "$unidad_energia" 2>/dev/null || systemctl is-active --quiet "$unidad_energia" 2>/dev/null; then
        gestor_energia_activo=1
        break
      fi
    done
    case "$TLP_SELECCION" in
      si) TLP_HABILITADO=1 ;;
      no) TLP_HABILITADO=0 ;;
      auto)
        if (( ACTUALIZAR )); then
          if systemctl is-enabled --quiet tlp.service 2>/dev/null; then TLP_HABILITADO=1; fi
        elif (( gestor_energia_activo )); then
          if preguntar_si_no "Hay otro gestor de energía activo. ¿Quieres sustituirlo por TLP?" no; then TLP_HABILITADO=1; fi
        elif [[ "$MODO_INSTALACION" != sin-paquetes ]] || systemctl is-enabled --quiet tlp.service 2>/dev/null; then
          TLP_HABILITADO=1
        fi
        ;;
    esac
fi

# Solo se pregunta si no hay ninguno; lo instala `asegurar_ayudante_aur`.
AYUDANTE_ELEGIDO=yay
if [[ "$MODO_INSTALACION" != sin-paquetes ]] && ((INTERACTIVE)) \
  && ! command -v yay >/dev/null 2>&1 && ! command -v paru >/dev/null 2>&1; then
  read -r -p "GiGiShell necesita un ayudante de AUR. ¿Cuál instalo? [1] yay (predeterminado)  [2] paru: " respuesta </dev/tty || respuesta=
  case "${respuesta,,}" in
    2|paru) AYUDANTE_ELEGIDO=paru ;;
    ""|1|yay) ;;
    *) die "Respuesta no válida: '$respuesta'. Vuelve a ejecutar el instalador y elige 1 o 2." ;;
  esac
fi

# El shell de inicio se cambia al final (configure_default_shell). Al actualizar no se toca.
CAMBIAR_SHELL=0
if [[ "$MODO_INSTALACION" != solo-paquetes ]] && (( ! ACTUALIZAR )); then
  shell_inicio="$(getent passwd "$(id -un)" | cut -d: -f7)"
  if [[ "${shell_inicio##*/}" == zsh ]] \
    || preguntar_si_no "El shell actual es $shell_inicio. ¿Quieres cambiarlo a Zsh?" si; then
    CAMBIAR_SHELL=1
  fi
fi

declare -A RUTAS_PEDIDAS=()
if [[ "$MODO_INSTALACION" != solo-paquetes ]] && (( INTERACTIVE && ! ACTUALIZAR && ! ASSUME_YES )); then
  preguntar_rutas_servicios
fi

# Sin este «sí», pacman y el ayudante de AUR se paran a pedir confirmación a mitad. También se
# pregunta al actualizar, por lo mismo. Sin terminal no se da por aceptado: hace falta ASSUME_YES=1.
if [[ "$MODO_INSTALACION" != sin-paquetes ]] && (( INTERACTIVE && ! ASSUME_YES )); then
  if preguntar_si_no "¿Instalar los paquetes sin pedir confirmación? (no tendrás que estar pendiente; con «no» podrás revisar la lista y los PKGBUILD de AUR)" si; then
    ASSUME_YES=1
  fi
fi
# --- Fin de las preguntas: a partir de aquí solo queda la contraseña de sudo ---

if [[ "$MODO_INSTALACION" != solo-paquetes ]]; then
  # El modelo de CPU queda anotado para que preflight avise si el equipo cambia de CPU
  # (un binario nativo puede morir con SIGILL en otra). Sin "model name" (ARM) queda uname -m.
  rust_cpu="$(sed -n 's/^model name[[:space:]]*:[[:space:]]*//p' /proc/cpuinfo 2>/dev/null | head -n1)"
  mkdir -p "$(dirname "$RUST_CONF")"
  rust_conf_nuevo="$(printf '# Escrito por install.sh. nativo=1: binarios Rust para esta CPU (target-cpu=native).\nnativo=%s\ncpu=%s' \
    "$RUST_NATIVO" "${rust_cpu:-$(uname -m)}")"
  (( EJECUTAR_TESTS )) || rust_conf_nuevo+=$'\ntests=0'
  # Solo si cambia: bin/rust-al-dia.sh usa su fecha para saber si hay que recompilar.
  [[ "$(cat "$RUST_CONF" 2>/dev/null)" == "$rust_conf_nuevo" ]] \
    || printf '%s\n' "$rust_conf_nuevo" > "$RUST_CONF"
  if [[ "$RUST_NATIVO" == 1 ]]; then
    info "Los binarios Rust se compilarán para la CPU de este equipo."
  fi
  if [[ -n "$ANANICY_AGS" && ( ! -r "$ANANICY_AGS_CONF" || "$(<"$ANANICY_AGS_CONF")" != "$ANANICY_AGS" ) ]]; then
    if ! printf '%s\n' "$ANANICY_AGS" > "$ANANICY_AGS_CONF"; then
      warn "No pude guardar la elección de prioridad del panel en $ANANICY_AGS_CONF."
      ANANICY_AGS=
    fi
  fi
fi

# Perfil de GPU de esta máquina, deducido del hardware. Vive aquí arriba y no dentro
# del paso `gpu` porque lo necesitan DOS pasos: `paquetes` (para saber si hay que
# instalar el driver VA-API de NVIDIA) y `gpu` (para escribir el perfil). Tenerlo dos
# veces era garantía de que un día dejaran de coincidir.
#
# Se lee /sys y no `lspci`: este modo puede correr con --sin-paquetes, donde pciutils
# no está garantizado, y un `command -v lspci` fallido dejaría el perfil sin elegir sin
# que se note. Clases PCI 0x03xxxx = VGA / 3D controller / Display controller.
detectar_perfil_gpu() {
  local dispositivo clase vendor nvidia=0 integrada=0 amd=0 encontrada=0
  for dispositivo in /sys/bus/pci/devices/*; do
    [[ -r "$dispositivo/class" && -r "$dispositivo/vendor" ]] || continue
    IFS= read -r clase < "$dispositivo/class" || continue
    [[ "$clase" == 0x03* ]] || continue
    IFS= read -r vendor < "$dispositivo/vendor" || continue
    encontrada=1
    case "$vendor" in
      0x10de) nvidia=1 ;;
      0x8086) integrada=1 ;;
      0x1002|0x1022) integrada=1; amd=1 ;;
    esac
  done
  ((encontrada)) || return 1
  if ((nvidia)); then
    # Híbrida solo en portátil: en un sobremesa con iGPU y NVIDIA la pantalla cuelga
    # casi siempre de la NVIDIA, que es lo que asume sobremesa-nvidia.
    if ((integrada)) && tiene_bateria; then printf 'laptop-hibrida'
    else printf 'sobremesa-nvidia'; fi
  elif ((amd)) && ! tiene_bateria; then
    printf 'sobremesa-amd'
  elif ((integrada)); then
    printf 'integrada'
  else
    return 1
  fi
}

# Un sudo que caduca a mitad de una instalación de veinte minutos abre un prompt de
# contraseña en medio del scroll de pacman, y con `curl | bash` ni siquiera puede leerse.
# Se pide una vez al principio y se renueva en segundo plano mientras dura el instalador.
SUDO_KEEPALIVE_PID=""
sudo_prime() {
  command -v sudo >/dev/null || return 0
  if ! sudo -n true 2>/dev/null; then
    info "Se necesitan permisos de administrador para instalar paquetes y archivos en /etc."
    run_interactive sudo -v || die "No se pudieron obtener permisos de sudo."
  fi
  [[ -n "$SUDO_KEEPALIVE_PID" ]] && return 0
  while true; do sudo -n true 2>/dev/null || break; sleep 50; done &
  SUDO_KEEPALIVE_PID=$!
}
limpiar_keepalive() {
  [[ -n "$SUDO_KEEPALIVE_PID" ]] && { kill "$SUDO_KEEPALIVE_PID" 2>/dev/null || true; }
  return 0
}
trap limpiar_keepalive EXIT

# Descargas largas que NO bloquean a nadie: se lanzan en segundo plano en cuanto es
# posible y se recogen al final, justo antes de validar.
#
# Las dos son puro tráfico de red y ningún paso intermedio depende de ellas:
#   - pkgfile      lista de archivos de los repositorios; solo la usa `command-not-found`.
#   - firmas ClamAV ~200 MB; solo las usa el escáner de descargas, ya en sesión.
# Antes se hacían en serie en mitad del instalador y su tiempo se SUMABA al de todo lo
# demás. Ahora se solapan con la instalación de paquetes, el checkout, los symlinks, los
# perfiles, el CSS y las bases MIME.
PKGFILE_PID=""
CLAMAV_PID=""
esperar_descargas_de_fondo() {
  if [[ -n "$PKGFILE_PID" ]]; then
    wait "$PKGFILE_PID" \
      || warn "No pude actualizar pkgfile; command-not-found funcionará tras ejecutar 'sudo pkgfile --update'."
    PKGFILE_PID=""
  fi
  if [[ -n "$CLAMAV_PID" ]]; then
    info "Esperando a que terminen de bajar las firmas de ClamAV ..."
    if wait "$CLAMAV_PID"; then
      CLAMAV_ESTADO="descargada"
    else
      CLAMAV_ESTADO="fallida"
      warn "No se pudieron descargar las firmas de ClamAV; el escáner no podrá analizar archivos hasta que se actualicen."
    fi
    CLAMAV_PID=""
  fi
}

# Restos de compilar: solo ocupan espacio, así que al terminar se borran a quien no desarrolla.
# Las cachés de yay/paru y Go son del usuario, no nuestras: se apunta lo que había ANTES de instalar
# paquetes y solo se quita lo que ha aparecido después. Lo demás no se toca: las copias de
# seguridad, y /var/cache/pacman/pkg, que sirve para volver a una versión anterior.
declare -A CACHES_PREVIAS=()
CACHES_ANOTADAS=0
caches_paquetes() {
  local cache="${XDG_CACHE_HOME:-$HOME/.cache}" ruta
  for ruta in "$cache"/yay/*/ "$cache"/paru/clone/*/ "$cache/go-build/" "$HOME/go/pkg/"; do
    [[ -d "$ruta" ]] && printf '%s\0' "${ruta%/}"
  done
  return 0
}
anotar_caches() {
  local ruta
  while IFS= read -r -d '' ruta; do CACHES_PREVIAS["$ruta"]=1; done < <(caches_paquetes)
  CACHES_ANOTADAS=1
}
limpiar_temporales() {
  local ruta
  local -a sobran=()
  if (( CACHES_ANOTADAS )); then
    while IFS= read -r -d '' ruta; do
      [[ -n "${CACHES_PREVIAS["$ruta"]:-}" ]] || sobran+=("$ruta")
    done < <(caches_paquetes)
  fi
  # Con un binario sin compilar se conserva: el reintento la aprovecha.
  if (( ! RUST_FALLO )) && [[ -d "$HOME/.cache/gigishell/cargo" ]]; then
    sobran+=("$HOME/.cache/gigishell/cargo")
  fi
  ((${#sobran[@]})) || return 0
  info "Borrando los archivos temporales de la instalación ..."
  # Go deja sus módulos en solo lectura, y así `rm` no puede con ellos.
  chmod -R u+w -- "${sobran[@]}" 2>/dev/null || true
  rm -rf -- "${sobran[@]}" \
    || warn "No se pudieron borrar todos los archivos temporales: ${sobran[*]}"
  rmdir -- "$HOME/go" 2>/dev/null || true
}

# Resumen de todo lo que quedó a medias. Sin esto, los avisos se pierden entre el scroll
# de pacman y una instalación degradada es indistinguible de una correcta: termina igual,
# con "Instalación base completa". Aquí se repiten juntos y al final del todo, que es lo
# único que se lee de verdad. Lo llaman los dos finales posibles: el completo y el de
# --solo-paquetes.
resumen_degradado() {
  if ((${#PAQUETES_FALLIDOS[@]})); then
    echo
    printf '\033[1;33mPaquetes que no se pudieron instalar (%d):\033[0m\n' "${#PAQUETES_FALLIDOS[@]}"
    printf '  - %s\n' "${PAQUETES_FALLIDOS[@]}"
    printf '  Reintento: %s -S --needed %s\n' "${AYUDANTE_AUR:-yay}" "${PAQUETES_FALLIDOS[*]}"
  fi
  if ((${#DEGRADED[@]})); then
    echo
    printf '\033[1;33mAvisos (%d) — la instalación terminó, pero esto quedó sin hacer:\033[0m\n' "${#DEGRADED[@]}"
    printf '  !! %s\n' "${DEGRADED[@]}"
  fi
}

# Instala una regla sudoers a partir de su plantilla versionada.
#
# VIVE AQUÍ, EN EL NIVEL SUPERIOR, y no dentro del bloque del paso `mime` como estaba:
# quien la llama es el paso `sistema` (TLP, ClamAV, limpieza), así que omitir MIME no debe
# impedir que la función esté definida y pueda usarse.
# La primera llamada salía con 127 «orden no encontrada», que con `set -e` ABORTA el
# instalador entero. Una función no es un paso; no puede colgar de que un paso corra. Tres bloques hacían
# esto mismo copiado y pegado (TLP, ClamAV, limpieza), cada uno con su `mktemp` sin
# comprobar: si /tmp estaba lleno o era de solo lectura, `mktemp` fallaba, `sed` escribía
# en una ruta vacía y `visudo -cf ""` validaba cualquier cosa. Aquí se comprueba una vez.
#
# El orden importa y es el mismo de antes: se materializa el usuario real en un temporal,
# se VALIDA con visudo y solo entonces se instala. Una regla sudoers malformada en
# /etc/sudoers.d rompe sudo en toda la máquina, así que nunca se escribe sin validar.
instalar_sudoers() {
  local plantilla="$1" destino="$2" aviso="$3" tmp resultado=0
  [[ -r "$plantilla" ]] || { warn "Falta la plantilla sudoers $plantilla; $aviso"; return 1; }
  tmp="$(mktemp)" || { warn "No pude crear un archivo temporal para $destino; $aviso"; return 1; }
  if ! sed "s/__GIGISHELL_USER__/$(id -un)/" "$plantilla" > "$tmp"; then
    rm -f "$tmp"
    warn "No pude preparar la regla sudoers $destino; $aviso"
    return 1
  fi
  if ! sudo bash "$GIGISHELL/bin/instalar-regla-sudoers.sh" "$tmp" "$destino"; then
    warn "La política activa de sudo no validó $destino; $aviso"
    resultado=1
  fi
  rm -f "$tmp"
  return "$resultado"
}

instalar_regla_sudoers() {
  local plantilla="$1" nombre="$2" aviso="$3" destino
  destino="$(destino_servicio sudoers "$nombre" "${RUTAS_PEDIDAS[sudoers]:-}")" || {
    warn "No hay un destino válido para sudoers ($nombre); $aviso"
    return 1
  }
  instalar_sudoers "$plantilla" "$destino" "$aviso" || return 1
  info "sudo lee $destino."
}

retirar_permiso_tlp() {
  local destino
  destino="$(archivo_visto_por_servicio sudoers gigishell-tlp)" || return 0
  if sudoers_lee_regla "$destino"; then
    sudo rm -f -- "$destino" || warn "No pude retirar el permiso sudoers anterior de TLP."
  fi
}

# ¿Coincide el archivo con alguna versión de esa base en el historial? Entonces lo pusimos nosotros
# y nadie lo ha editado. Solo compara identificadores: el clon es parcial y no hay que bajar nada.
base_xdg_es_nuestra() {
  local hash historial
  hash="$(git hash-object --no-filters -- "$1" 2>/dev/null)" || return 1
  historial="$(GIT_NO_LAZY_FETCH=1 gigishell log --format= --raw --no-abbrev --no-renames \
    HEAD -- ":(top,glob)*/$2" 2>/dev/null)" || return 1
  [[ "$historial" == *" $hash "* ]]
}

instalar_regla_ananicy_ags() {
  local destino=/etc/ananicy.d/gigishell-ags.rules unidad=ananicy-cpp.service
  if ! systemctl cat "$unidad" >/dev/null 2>&1; then
    warn "No encontré $unidad; no se pudo configurar la prioridad del panel."
    return 0
  fi
  if [[ ! -f "$destino" ]] && ! sudo install -Dm644 "$1" "$destino"; then
    warn "No pude instalar la regla de Ananicy para el panel."
    return 0
  fi
  if systemctl is-active --quiet "$unidad" 2>/dev/null; then
    sudo systemctl try-reload-or-restart "$unidad" \
      || warn "No pude recargar Ananicy; la regla del panel se leerá en el próximo arranque del servicio."
  elif systemctl is-enabled --quiet "$unidad" 2>/dev/null; then
    sudo systemctl start "$unidad" || warn "No pude arrancar Ananicy para aplicar la prioridad del panel."
  else
    sudo systemctl enable --now "$unidad" || warn "No pude habilitar o arrancar Ananicy para aplicar la prioridad del panel."
  fi
}

# El ayudante de AUR es OBLIGATORIO: instala los paquetes de repo y los de AUR en la MISMA
# transacción, así que no hay que decidir por adelantado de dónde sale cada nombre. Ya no
# existe la vía «solo pacman»: dejaba fuera AGS/Astal (son de AUR) y terminaba en un
# escritorio sin shell. Si hay los dos se usa yay. Lo fija `asegurar_ayudante_aur`.
AYUDANTE_AUR=""

# Detecta yay/paru y, si no hay ninguno, instala el elegido al principio (AYUDANTE_ELEGIDO).
#
# Se instala desde AUR el `-bin` (makepkg solo reempaqueta el binario publicado, no compila
# Go/Rust). base-devel y git se piden con `-Syu`, no `-Sy`: instalar contra bases recién
# bajadas sin actualizar es una actualización parcial.
asegurar_ayudante_aur() {
  if command -v yay >/dev/null 2>&1; then AYUDANTE_AUR=yay; return 0; fi
  if command -v paru >/dev/null 2>&1; then AYUDANTE_AUR=paru; return 0; fi

  local eleccion="$AYUDANTE_ELEGIDO" dir
  local -a confirmar=()
  ((ASSUME_YES)) && confirmar=(--noconfirm)
  info "Instalando $eleccion desde AUR ($eleccion-bin) ..."
  run_interactive sudo pacman -Syu --needed "${confirmar[@]}" base-devel git \
    || die "No se pudieron instalar base-devel y git, necesarios para compilar $eleccion."
  dir="$(mktemp -d)" || die "No pude crear un directorio temporal para compilar $eleccion."
  if ! git clone --depth 1 "https://aur.archlinux.org/$eleccion-bin.git" "$dir/$eleccion-bin" \
    || ! (cd "$dir/$eleccion-bin" && run_interactive makepkg -si "${confirmar[@]}"); then
    rm -rf "$dir"
    die "No se pudo compilar $eleccion-bin desde AUR; instálalo a mano y vuelve a ejecutar el instalador."
  fi
  rm -rf "$dir"
  command -v "$eleccion" >/dev/null 2>&1 \
    || die "$eleccion no quedó instalado; instálalo a mano y vuelve a ejecutar el instalador."
  AYUDANTE_AUR="$eleccion"
}

# Rust es OBLIGATORIO: los procesos del shell que pasaron a Rust (eventd, almacenamiento,
# brillo, notif-respaldo, vista-escritorio, transicion-fondo) ya no tienen versión bash o
# TypeScript de respaldo, así que sin compilarlos el shell queda a medias. Si falta, se
# instala con el instalador oficial de rustup; si después sigue sin haber, se cancela.
# (Cuando la distribución traiga Rust como trae gcc para C, esto pasará a ser un paquete
# más de la lista.)
#
# Se comprueba `cargo --version` y no solo `command -v cargo`: el paquete `rustup` de
# pacman deja el proxy `cargo` sin toolchain, y ese proxy existe pero no compila nada.
rust_listo() { cargo --version >/dev/null 2>&1; }
asegurar_rust() {
  # rustup deja cargo en ~/.cargo/bin, que no siempre está en el PATH de un script no
  # interactivo; se añade para no dar por ausente algo que sí está.
  export PATH="$HOME/.cargo/bin:$PATH"
  if ! rust_listo; then
    if command -v rustup >/dev/null 2>&1; then
      info "rustup está instalado pero sin toolchain; instalando la estable (rustup default stable) ..."
      rustup default stable || true
    else
      info "GiGiShell necesita Rust para compilar sus procesos. Instalándolo con rustup (https://sh.rustup.rs) ..."
      curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y || true
    fi
  fi
  rust_listo \
    || die "Rust sigue sin estar disponible (cargo no responde); se cancela la instalación del shell. Instálalo y vuelve a ejecutar bash ~/GiGiShell/install.sh"
  command -v cc >/dev/null 2>&1 \
    || die "Hay Rust pero no un enlazador (cc); se cancela la instalación del shell. Instala base-devel y vuelve a ejecutar bash ~/GiGiShell/install.sh"
}

PAQUETES_FALLIDOS=()

# UNA transacción para todo: sincronización, actualización del sistema, repos oficiales y AUR.
#
# Antes eran tres pasadas: `sudo pacman -Syyu` (con -yy, que vuelve a bajar TODAS las bases
# aunque estén al día), `sudo pacman -S` con la lista oficial y `paru/yay -S` con AGS/Astal.
# Tres confirmaciones, tres resoluciones de dependencias y la base sincronizada dos veces.
# Con `-Syu --needed` en el ayudante: las bases se bajan solo si cambiaron, lo ya instalado y
# al día no se reinstala, y si un repo configurado ofrece AGS/Astal como binario
# (chaotic-aur) se coge esa versión en vez de compilar `libastal-meta`.
# Contrapartida asumida: el ayudante, con -u, también actualiza los paquetes de AUR.
#
# Un solo paquete malo no se lleva por delante al resto: antes, con `set -e`, un nombre
# renombrado río arriba tumbaba el instalador antes de los symlinks. Si el lote falla
# (un nombre renombrado, un conflicto) se reintenta paquete a paquete con `-S --needed`
# —la base ya está sincronizada— para aislar al culpable y seguir con los demás. Lo que no
# entre se anota y sale en el resumen final.
#
# Pero rechazar la confirmación TAMBIÉN sale con 1: pacman, yay y paru no distinguen «el
# usuario dijo que no» de «un paquete falló». Sin preguntar, un «no» acababa en el bucle de
# reintentos, con la salida tapada y cada paquete esperando una confirmación invisible:
# parecía colgado. Así que, con alguien delante, se le pregunta; «no» (el predeterminado)
# detiene el instalador. Con ASSUME_YES=1 nadie pudo rechazar nada: fue un fallo real.
paquetes_instalar() {
  local -a disponibles=("$@") fallidos=()
  local paquete
  # Sin estas opciones, un paquete AUR abre las preguntas de revisión del PKGBUILD, que en
  # `curl | bash` no puede contestar nadie. yay y paru comparten la orden y todas las
  # opciones salvo esa: paru la salta con una opción y yay con sus tres respuestas.
  local -a flags=(--needed) sin_preguntas=(--noconfirm --removemake)
  [[ "$AYUDANTE_AUR" == paru ]] && sin_preguntas+=(--skipreview) \
    || sin_preguntas+=(--answerdiff=None --answeredit=None --answerclean=None)
  # Solo con ASSUME_YES=1: por defecto se respeta que el usuario quiera revisar lo que se
  # compila y confirmar la transacción.
  ((ASSUME_YES)) && flags+=("${sin_preguntas[@]}")
  ((${#disponibles[@]})) || { warn "No hay paquetes instalables; omito esta operación."; return 0; }

  if run_interactive "$AYUDANTE_AUR" -Syu "${flags[@]}" "${disponibles[@]}"; then
    return 0
  fi

  if (( ! ASSUME_YES )); then
    preguntar_si_no "La instalación de paquetes no se completó. Si la rechazaste, responde que no y el instalador se detiene. ¿Reintento paquete a paquete para localizar el fallo?" no \
      || die "Instalación detenida: no se completó la actualización e instalación de paquetes."
  fi
  # Aceptar el reintento ya es la confirmación: cada paquete va sin preguntas, porque su
  # salida está tapada y una pregunta ahí no la vería nadie.
  warn "Falló la instalación conjunta; reintento paquete a paquete para localizar el problema."
  for paquete in "${disponibles[@]}"; do
    pacman -Qq "$paquete" >/dev/null 2>&1 && continue
    run_interactive "$AYUDANTE_AUR" -S --needed "${sin_preguntas[@]}" "$paquete" >/dev/null 2>&1 \
      || fallidos+=("$paquete")
  done
  if ((${#fallidos[@]})); then
    PAQUETES_FALLIDOS+=("${fallidos[@]}")
    warn "No se pudieron instalar: ${fallidos[*]}"
    warn "Reintenta luego con: $AYUDANTE_AUR -S --needed ${fallidos[*]}"
  fi
  return 0
}

# Un venv sirve mientras tenga intérprete Y paquetes para SU versión: bin/python enlaza a
# /usr/bin/python3, así que al pasar de 3.14 a 3.15 sigue siendo ejecutable pero no importa nada.
venv_sirve() {   # carpeta
  local interprete
  [[ -x "$1/bin/python" ]] || return 1
  interprete="$(readlink -f "$1/bin/python")"
  [[ -d "$1/lib/${interprete##*/}/site-packages" ]]
}

# El idioma que hypr/gigishell/env.lua fija para las fechas (LC_TIME): sin generarlo, las apps caen
# al formato C sin avisar. Las líneas de locale.gen de glibc acaban en espacios.
generar_locale() {   # idioma, p. ej. es_ES.UTF-8
  local linea="$1 UTF-8"
  locale -a 2>/dev/null | grep -ix "${1%.UTF-8}.utf8" >/dev/null && return 0
  [[ -f /etc/locale.gen ]] || { warn "No existe /etc/locale.gen; genera $1 a mano."; return 0; }
  info "Generando el idioma $1 ..."
  if grep -qE "^#$linea *\$" /etc/locale.gen; then
    sudo sed --follow-symlinks -i -E "s|^#($linea) *\$|\1|" /etc/locale.gen
  elif ! grep -qE "^$linea *\$" /etc/locale.gen; then
    printf '%s\n' "$linea" | sudo tee -a /etc/locale.gen >/dev/null
  fi && sudo locale-gen \
    || warn "No pude generar $1 (las fechas saldrán en formato C): descoméntalo en /etc/locale.gen y ejecuta sudo locale-gen."
}

# La base de pacman puede estar bloqueada por una actualización en otra terminal o por el
# monitor de actualizaciones del propio escritorio. Sin esto el fallo salía como un error
# de pacman a media instalación; comprobarlo antes permite decir qué pasa y no empezar.
comprobar_pacman_libre() {
  [[ -e /var/lib/pacman/db.lck ]] || return 0
  # Se mira /proc a pelo, sin fuser (psmisc) ni pgrep (procps-ng): esta comprobación corre
  # ANTES de instalar nada, así que no puede depender de un paquete que quizá falte —
  # sería un fallo de la comprobación disfrazado de "no hay pacman corriendo".
  local comm_file pid comando
  for comm_file in /proc/[0-9]*/comm; do
    [[ -r "$comm_file" ]] || continue
    IFS= read -r comando < "$comm_file" 2>/dev/null || continue
    case "$comando" in
      pacman|pacman-key|paru|yay|checkupdates|pamac*)
        pid="${comm_file#/proc/}"; pid="${pid%/comm}"
        die "Hay otro gestor de paquetes en marcha ($comando, PID $pid). Espera a que termine y vuelve a ejecutar el instalador."
        ;;
    esac
  done
  warn "Existe /var/lib/pacman/db.lck pero ningún gestor de paquetes lo usa (¿una actualización interrumpida?)."
  die "Elimina el archivo con 'sudo rm /var/lib/pacman/db.lck' y vuelve a ejecutar el instalador."
}

install_packages() {
  local official=(
    git curl python xdg-utils shared-mime-info base-devel util-linux polkit
    less man-db tar hwinfo openbsd-netcat
    # Estas cuatro llegaban SIEMPRE como dependencia transitiva de otra cosa, así que
    # nunca se notó que no estaban declaradas. Se declaran porque su ausencia no da
    # error, da un escritorio a medias:
    #   procps-ng  pgrep/pkill — los usan 21 ficheros; sin ellos ningún *-monitor.sh se
    #              relanza ni se detiene, y `hyprctl reload full-reset` deja duplicados.
    #   glib2      gsettings (el tema oscuro y los iconos de las apps GTK, autostart.lua)
    #              y `gio trash`, que es como manda a la papelera Ajustes > Almacenamiento.
    #   fontconfig fc-match, que es con lo que preflight.sh comprueba las fuentes.
    #   gawk       awk con extensiones GNU en los scripts de análisis.
    procps-ng glib2 fontconfig gawk
    # expac: el inventario de paquetes de Ajustes > Almacenamiento (nombre, tamaño en bytes,
    # razón de instalación, fecha y descripción de una pasada). `pacman -Qi` hace lo mismo en
    # ~285 ms contra los ~18 ms de expac; el analizador cae a `pacman -Qi` si falta, así que su
    # ausencia solo se nota en el reloj.
    expac
    # pacman-contrib: da `checkupdates` a updates-monitor.sh (sincroniza su propia BD
    # temporal en vez de leer la del sistema). Sin él el monitor sigue funcionando
    # cayendo a `pacman -Qu`, pero eso exige una BD ya sincronizada por el usuario.
    # Da además `paccache`, que es quien limpia la caché de paquetes desde Ajustes >
    # Liberar espacio y quien simula (`-d`) cuánto liberaría antes de tocar nada.
    pacman-contrib
    # Mantén esta pila en paquetes estables. qt6ct + Breeze proporcionan el
    # tema Qt; hyprqt6engine-git no es necesario y fuerza bibliotecas -git.
    hyprland hyprlock hypridle hyprpolkitagent hyprsunset uwsm
    # sddm: el gestor de sesión. No estaba declarado y nadie lo echaba en falta porque
    # CachyOS lo trae de serie en su ISO — pero una instalación desde un Arch pelado
    # terminaba "completa" y arrancaba en un TTY, sin nada que lanzara Hyprland. El paso
    # `sddm` lo configura y lo activa; aquí solo se garantiza que el paquete exista.
    sddm
    # Los tres Qt que necesita el TEMA del saludador (system/sddm/tema/, ver su README):
    #   qt6-svg               los iconos de Assets/ son SVG; sin él los botones de
    #                         apagar/reiniciar/usuario salen en blanco.
    #   qt6-multimedia-ffmpeg el fondo es un .mp4; sin el backend de ffmpeg el vídeo no
    #                         arranca y se queda el PNG de reserva. No da ningún error:
    #                         parece que el tema simplemente no está animado.
    #   qt6-virtualkeyboard   el teclado en pantalla. Es el peligroso de los tres: el paso
    #                         `sddm` solo escribe InputMethod=qtvirtualkeyboard si encuentra
    #                         su módulo QML, porque fijarlo sin el paquete deja el greeter
    #                         sin arrancar (pantalla negra al encender, sin mensaje).
    qt6-svg qt6-multimedia-ffmpeg qt6-virtualkeyboard
    # hyprcursor: Hyprland ya depende de la librería, pero el paso 10 usa el
    # BINARIO hyprcursor-util (mismo paquete) para generar la mitad hyprcursor
    # del tema de puntero. Se pide explícito para que sea una dependencia
    # declarada del instalador y no un efecto colateral de otro paquete.
    #
    # xcur2png NO es adorno: `hyprcursor-util --extract` no lee los XCursor él mismo,
    # se los pasa a ese binario (comprueba `xcur2png --help` y aborta con "missing
    # dependency: -x requires xcur2png"). El paquete hyprcursor NO lo arrastra —en Arch
    # ni siquiera figura como optdepend— así que en una máquina recién instalada el paso
    # 10 fallaba SIEMPRE, y el aviso que salía ("no pude generar el tema hyprcursor
    # 'Bibata-Modern-Ice' … elige otro con --list") mandaba a cambiar de tema cuando
    # ningún tema iba a funcionar. Aquí la única cura es declararlo.
    hyprcursor xcur2png
    # xorg-xwayland: hypr/gigishell/reglas.lua tiene reglas específicas para ventanas
    # XWayland (el arreglo de arrastres) y monitores.lua configura su escalado. Hyprland
    # solo lo recomienda, no lo requiere: sin él las apps X11 (Steam, juegos, instaladores)
    # no abren y el fallo aparece como "la app no arranca", no como una dependencia ausente.
    xorg-xwayland
    xdg-desktop-portal-hyprland xdg-desktop-portal-gtk qt6-wayland qt6ct
    gjs gtk4-layer-shell gobject-introspection dart-sass
    # noto-fonts (además del -emoji): qt6ct/qt6ct.conf fija "Noto Sans" y "Noto Sans Mono"
    # como fuentes general y monoespaciada de TODAS las apps Qt, y preflight.sh lo exige.
    # Solo estaba noto-fonts-emoji, que no trae ninguna de las dos: sin esto Qt cae a la
    # fuente sustituta que le toque y las ventanas salen con otra tipografía y otra métrica.
    ttf-meslo-nerd ttf-cascadia-code-nerd noto-fonts noto-fonts-emoji
    # squeekboard: teclado en pantalla de Ajustes > Teclado (apagado de fábrica). Hyprland no trae
    # ninguno; sin él la fila sale insensible y pide instalarlo.
    squeekboard
    rofi rofimoji wtype cliphist wl-clipboard wl-clip-persist imagemagick brightnessctl ddcutil playerctl
    qalculate-gtk wf-recorder grim slurp jq hyprshot btop
    # Dependencias directas de las funciones de cámara: v4l-utils da controles y
    # formatos V4L2, psmisc aporta fuser para detectar procesos que usan el dispositivo,
    # y mpv abre la vista previa. Haruna ya traía mpv indirectamente, pero el shell lo
    # ejecuta directamente y debe declararlo por sí mismo.
    v4l-utils psmisc mpv
    # python-pillow: lo importa ags/scripts/acento-fondo.py, el extractor de «Enfatizar
    # fondo de escritorio». Nunca estuvo declarado: llegaba como dependencia de otro paquete
    # y una limpieza de huérfanos se lo llevó (2026-10-02). El extractor sale con 1, el shell
    # se queda con la paleta de fábrica y el ajuste parece colgado, sin ningún aviso en
    # pantalla. Declarado aquí queda marcado como explícito y deja de ser huérfano.
    python-pillow
    # libcanberra: reproduce el `sound-name` de las notificaciones (alarmas y temporizador del
    # panel de reloj). Sin él la alerta se ve pero no suena, sin error visible.
    libcanberra
    # sound-theme-freedesktop: los ficheros que libcanberra resuelve por NOMBRE
    # (`alarm-clock-elapsed`, `complete`). Llegaba siempre como dependencia transitiva y por
    # eso nunca se notó que no estaba declarado, pero su ausencia es el fallo mudo perfecto:
    # canberra-gtk-play no encuentra la entrada, no imprime nada, y la alarma simplemente NO
    # SUENA. Un `sound-name` se resuelve primero contra ~/GiGiShell/audio (ver audio/README.md) y
    # solo se delega en el tema cuando allí falta, así que el agujero depende de qué sonidos
    # tenga el usuario en esa carpeta.
    #
    # Se declara ahora porque la SUSPENSIÓN FALSA depende de ello: sus ajustes por defecto
    # prometen que las alarmas siguen sonando con el equipo "dormido"
    # (docs/suspension-falsa.md, «Alarmas, temporizador y No molestar»), y un despertador que
    # no suena porque falta un paquete que nadie declaró es el peor fallo de esa función.
    sound-theme-freedesktop
    # cava: la FFT de la onda de Spotify de la barra. Sin él la onda no falla, cae a su
    # animación procedimental — así que es una mejora, no un requisito.
    cava
    nm-connection-editor blueman fish
    # kconfig: da kreadconfig6/kwriteconfig6, que usa bin/configurar-dolphin.sh (paso 4
    # de este instalador) y bin/preflight.sh ya exige explícitamente.
    kitty firefox dolphin kservice kconfig breeze ffmpegthumbs kdegraphics-thumbnailers
    ark 7zip unrar elisa filelight gwenview haruna kate kfind kolourpaint
    libreoffice-fresh libreoffice-fresh-es okular partitionmanager simple-scan
    tela-circle-icon-theme-grey
    zsh oh-my-zsh-git zsh-completions zsh-autosuggestions
    zsh-syntax-highlighting zsh-history-substring-search zsh-theme-powerlevel10k
    fzf eza bat duf pkgfile fastfetch
    libpulse pipewire pipewire-audio pipewire-pulse pipewire-alsa wireplumber
    gst-plugin-pipewire libnotify awww upower libgudev
    # Fondos de vídeo: mpvpaper los pinta (repo de CachyOS, AUR en Arch); ffmpeg saca sus fotogramas.
    mpvpaper ffmpeg
    smartmontools lm_sensors pciutils usbutils udisks2 lsof ntfsprogs dosfstools exfatprogs
    alsa-utils inotify-tools dbus kmod
    networkmanager bluez bluez-utils xdg-user-dirs
    clamav firejail bubblewrap file cups geoclue gamemode
    # mesa-utils (glxinfo/eglinfo) y vulkan-tools (vulkaninfo): los gráficos de Ajustes > Sistema.
    mesa-utils vulkan-tools lshw
  )
  local -a paquetes_desarrollo=(
    neovim github-cli
    # El hook de pre-push optimiza las imágenes PNG y los sonidos Ogg FLAC.
    oxipng flac
    # Los contratos de tests/ leen el bus del sistema a través de este proxy.
    xdg-dbus-proxy
  )

  command -v pacman >/dev/null || die "La instalación automática de paquetes solo admite Arch/CachyOS. Usa --sin-paquetes y sigue las instrucciones de docs/SETUP.md."
  command -v sudo >/dev/null || die "Falta sudo. Instálalo y concede permisos al usuario antes de continuar."
  comprobar_pacman_libre
  sudo_prime

  # Antes de sincronizar nada: sin yay/paru no se sigue (ver asegurar_ayudante_aur).
  asegurar_ayudante_aur

  # Pacman acepta paquetes -git como proveedores de hyprutils/hyprlang. Si ya
  # están presentes, instalar Hyprland estable puede abrir un diálogo de
  # conflictos o, peor, conservar una mezcla con ABI incompatible. No se
  # desinstalan solos porque una máquina puede usar hyprland-git a propósito.
  local paquete
  local -a pila_hyprland_incompatible=()
  for paquete in hyprland-git hyprqt6engine-git hyprutils-git hyprlang-git; do
    pacman -Qq "$paquete" >/dev/null 2>&1 && pila_hyprland_incompatible+=("$paquete")
  done
  if (( ${#pila_hyprland_incompatible[@]} )); then
    warn "Hay paquetes incompatibles con la pila estable que instala GiGiShell:"
    printf '  - %s\n' "${pila_hyprland_incompatible[@]}" >&2
      die "No se modificará esa pila automáticamente. Sigue los pasos de recuperación de docs/SETUP.md y vuelve a ejecutar el instalador."
  fi

  # CachyOS ofrece su perfil Pure de Fish y el actualizador de mirrors. En Arch
  # puro esos paquetes no existen, así que solo se agregan cuando el repositorio
  # configurado los proporciona.
  local optional_official
  for optional_official in cachyos-fish-config cachyos-rate-mirrors; do
    pacman -Si "$optional_official" >/dev/null 2>&1 && official+=("$optional_official")
  done

  # bibata-cursor-theme no está en los repos oficiales (vive en chaotic-aur y en AUR);
  # el ayudante lo resuelve desde donde esté.
  official+=(bibata-cursor-theme)
  # También sirve un paquete alternativo que aporte `code`.
  command -v code >/dev/null 2>&1 || official+=(code)

  if (( DESARROLLO )); then
    official+=("${paquetes_desarrollo[@]}")
  fi

  # TLP solo en portátiles. El paso 9 instala sus perfiles conmutables ÚNICAMENTE si
  # `tlp` ya existe, y nadie lo instalaba nunca: Ajustes > Energía se quedaba sin el
  # selector Normal/Ahorro en una máquina recién instalada, sin decir por qué. En un
  # sobremesa no se instala a propósito — TLP ahí no aporta y compite con
  # power-profiles-daemon si el usuario lo tiene.
  if (( TLP_HABILITADO )); then
    official+=(tlp tlp-rdw)
  else
    tiene_bateria || info "No se detectó batería; TLP solo se instala en portátiles."
    (( gestor_energia_activo )) && info "Se conserva el gestor de energía activo; no se instalará TLP."
  fi

  # Controlador VA-API de NVIDIA, solo si hay una NVIDIA. El perfil que el paso `gpu`
  # elige para esas máquinas (sobremesa-nvidia) exporta LIBVA_DRIVER_NAME=nvidia y
  # NVD_BACKEND=direct, y sin este paquete esa
  # variable apunta a un driver que NO EXISTE: la aceleración de vídeo por hardware no
  # se degrada, deja de funcionar, y no lo dice nadie. El propio perfil ya avisaba
  # ("Requiere el paquete 'libva-nvidia-driver'") pero el instalador no lo instalaba,
  # así que la promesa dependía de que el usuario leyera un comentario en un .lua.
  #
  # El resto de la pila NVIDIA (nvidia-utils y el módulo del kernel) NO se toca a
  # propósito: el módulo va atado al kernel de cada máquina (aquí, por ejemplo,
  # linux-cachyos-nvidia-open) y elegirlo mal deja el equipo sin arrancar a la sesión
  # gráfica. Este paquete, en cambio, no depende del kernel.
  # Se mira el perfil YA ELEGIDO antes que la detección, por la misma razón por la que
  # el paso `gpu` nunca pisa un fichero existente: la elección del usuario manda.
  # laptop-hibrida NO entra aunque lleve una NVIDIA: ese perfil deja el vídeo en la
  # Intel a propósito y no toca LIBVA_DRIVER_NAME.
  perfil_gpu_efectivo=""
  if [[ -s "$GPU_PERFIL" ]]; then
    perfil_gpu_efectivo="$(tr -d '[:space:]' < "$GPU_PERFIL")"
  else
    perfil_gpu_efectivo="$(detectar_perfil_gpu 2>/dev/null || true)"
  fi
  case "$perfil_gpu_efectivo" in
    sobremesa-nvidia) official+=(libva-nvidia-driver) ;;
    sobremesa-amd) official+=(mesa vulkan-radeon linux-firmware-amdgpu) ;;
  esac

  # AGS y las bibliotecas Astal entran EN LA MISMA LISTA, no en una pasada aparte.
  # Son dependencias del escritorio como cualquier otra; que su origen habitual sea AUR
  # es un detalle del proveedor, no una fase distinta de la instalación. Metidas aquí:
  #   - una sola confirmación y una sola resolución de dependencias,
  #   - si un repo configurado las ofrece como binario (chaotic-aur las tiene), se
  #     instalan como binario y NO se compila `libastal-meta`, que era lo que convertía
  #     una instalación nueva en una espera de varios minutos.
  # El `--needed` hace que en una reejecución no se toquen: ya no hace falta el sondeo de
  # `command -v ags` + los ocho typelibs que había aquí para decidir si valía la pena.
  official+=(aylurs-gtk-shell-git libastal-meta)

  if [[ "$ANANICY_AGS" == si ]] && ! pacman -T ananicy-cpp >/dev/null 2>&1; then
    official+=(ananicy-cpp)
  fi

  # pkgfile en SEGUNDO PLANO: descarga la lista de ficheros de los 7 repos (decenas de
  # MB) y no la necesita ningún paso posterior — solo el `command-not-found` del shell,
  # que se usa después de instalar. Se espera al final (`esperar_descargas_de_fondo`),
  # justo antes de validar. Es tiempo que antes se sumaba y ahora se solapa.
  if command -v pkgfile >/dev/null 2>&1; then
    info "Actualizando el índice de pkgfile en segundo plano ..."
    sudo -n pkgfile --update >/dev/null 2>&1 &
    PKGFILE_PID=$!
  fi

  info "Actualizando el sistema e instalando ${#official[@]} paquetes en una operación con $AYUDANTE_AUR ..."
  paquetes_instalar "${official[@]}"

  # Uno por uno y no en una sola orden: `systemctl enable --now a b` falla ENTERO si una
  # de las dos unidades no existe (bluez no instalado, por ejemplo), y entonces la red
  # tampoco quedaba activada aunque NetworkManager sí estuviera.
  local -a unidades=(NetworkManager.service bluetooth.service)
  # TLP solo donde se instaló (portátil, ver más arriba). Sin habilitar su unidad, el
  # perfil de /etc/tlp.conf NO se aplica al arrancar ni al cambiar de AC a batería: el
  # selector de Ajustes > Energía seguía funcionando —el helper hace `tlp start`, que
  # actúa en caliente— pero cada reinicio empezaba sin TLP hasta que alguien lo movía
  # a mano o entraba en modo ahorro. `tlp-rdw` no tiene unidad propia que activar (va
  # por dispatcher de NetworkManager).
  if (( TLP_HABILITADO )); then
    unidades+=(tlp.service)
    # TLP y los demás gestores de energía se pelean por los mismos ajustes del kernel
    # (governor, EPP, ASPM) y el resultado depende de quién escriba el último: el portátil
    # acaba con una mezcla que no es ninguno de los dos perfiles. Es un requisito de TLP,
    # no una preferencia nuestra. CachyOS trae power-profiles-daemon activo en varias de
    # sus ediciones, así que en una máquina recién instalada esto pasa por defecto.
    # Se DESACTIVAN, no se enmascaran: revertirlo es un `systemctl enable --now`.
    #
    # La lista es la MISMA que comprueba el propio TLP, y por eso no basta con ppd: si
    # cualquiera de estas sigue viva, `tlp init start` ABORTA con "conflicting power
    # management service is active" y el arranque en caliente de tlp.service falla —
    # justo lo que dejaba la instalación avisando de que no pudo activar TLP. `tuned` entra
    # con nombre propio porque `tuned-ppd` *provee* power-profiles-daemon: mirar solo el
    # nombre de ppd no la ve.
    local conflicto
    for conflicto in power-profiles-daemon.service tuned.service auto-cpufreq.service; do
      systemctl is-enabled --quiet "$conflicto" 2>/dev/null ||
        systemctl is-active --quiet "$conflicto" 2>/dev/null || continue
      info "Desactivando $conflicto: entra en conflicto con TLP (lo usa Ajustes > Energía)."
      sudo systemctl disable --now "$conflicto" \
        || warn "No se pudo desactivar $conflicto; entrará en conflicto con TLP. Desactívalo con: sudo systemctl disable --now $conflicto"
    done
  fi
  info "Activando los servicios que usa el panel de red, Bluetooth y la energía ..."
  # `enable` y `start` SEPARADOS, y en ese orden. `systemctl enable --now` es UN solo
  # comando con dos efectos de vidas distintas —dejar la unidad activada para los
  # próximos arranques, y arrancarla ahora— y basta con que falle el segundo para
  # perder los dos: eso es lo que pasaba con `tlp.service`, que al arrancar en caliente
  # puede negarse (TLP aborta si detecta otro gestor de energía todavía vivo, y el
  # `disable --now` de power-profiles-daemon de más arriba no siempre ha terminado de
  # soltar los ajustes del kernel). El instalador avisaba "no pude activar tlp.service"
  # y el equipo se quedaba SIN la unidad activada, cuando el `enable` habría funcionado
  # perfectamente — de ahí que un `sudo systemctl enable tlp` a mano después lo
  # arreglara siempre. Ahora un arranque en caliente fallido no cancela la activación:
  # peor caso, TLP entra en el siguiente reinicio, que es cuando importa.
  local unidad estado_enable estado_start
  for unidad in "${unidades[@]}"; do
    systemctl list-unit-files "$unidad" >/dev/null 2>&1 || {
      warn "La unidad $unidad no existe (¿falló su paquete?); no la activo."
      continue
    }

    if systemctl is-enabled --quiet "$unidad" 2>/dev/null; then
      estado_enable=0
    elif estado_enable="$(sudo systemctl enable "$unidad" 2>&1)"; then
      estado_enable=0
    else
      warn "No pude activar $unidad para los próximos arranques: ${estado_enable:-error de systemctl}"
      estado_enable=1
    fi

    systemctl is-active --quiet "$unidad" 2>/dev/null && continue
    estado_start="$(sudo systemctl start "$unidad" 2>&1)" && continue
    # Sólo se pierde el efecto de ESTA sesión; si el enable quedó hecho, el aviso lo dice
    # para no mandar al usuario a arreglar algo que ya está bien.
    if (( estado_enable == 0 )); then
      warn "$unidad quedó activada pero no arrancó ahora (${estado_start:-error de systemctl}); se aplicará al reiniciar."
    else
      warn "No pude arrancar $unidad (${estado_start:-error de systemctl}); actívala antes de iniciar Hyprland."
    fi
  done
}

# ¿El shell de login de $1 en /etc/passwd es el binario $2? Relee /etc/passwd en cada
# llamada a propósito: es lo que permite usarla como verificación DESPUÉS del chsh.
# readlink -f a los dos lados porque /bin/zsh y /usr/bin/zsh son el mismo binario en
# Arch, y compararlos como cadenas hacía que cada reejecución intentase el chsh otra vez.
shell_de_login_es() {
  local usuario="$1" objetivo="$2" actual
  actual="$(getent passwd "$usuario" | cut -d: -f7)"
  [[ "$(readlink -f "$actual" 2>/dev/null)" == "$(readlink -f "$objetivo")" ]]
}

# Cambiar el shell es el ÚLTIMO paso y no puede ser fatal: llegados aquí todo lo demás
# ya está instalado, y morir por el shell dejaba un escritorio completo reportado como
# instalación fallida. Va con sudo porque `chsh` a secas pide contraseña otra vez, y a esas
# alturas puede no haber nadie delante. La pregunta se hace al principio (CAMBIAR_SHELL).
#
# El shell de login es ZSH, y Fish NO es una alternativa a medio camino: son dos shells
# paralelos, corre uno u otro, y todo el trabajo está en Zsh. `fish-parity.zsh` reproduce
# sobre Zsh lo que da Fish (rutas y MANPAGER de cachyos-config.fish, sus alias y
# funciones, el historial con fecha, la búsqueda por fragmento con las flechas, la paleta
# exacta del tema por defecto de Fish y su Ctrl+C). Fish se instala como REFERENCIA de esa
# paridad —por eso el preflight solo le comprueba la sintaxis—, no para usarlo: un login
# en Fish pierde los ~270 alias de Zsh (todo el plugin git de Oh My Zsh y los atajos de
# navegación) y se queda en unos 30.
#
# `chsh` NO SIRVE COMO SEÑAL DE ÉXITO. Devuelve 0 en casos donde /etc/passwd no cambia
# —PAM lo deniega y lo reporta por stderr, o el shell no está en /etc/shells y algunas
# implementaciones solo avisan—, así que fiarse del código de salida dejaba una
# instalación "completa" con la terminal abriendo el shell de antes y ni un error a la
# vista: el mismo fallo mudo que el symlink de `display-manager.service` en el paso
# `sddm`. Por eso se vuelve a leer /etc/passwd DESPUÉS y es esa lectura, no el rc, la que
# decide si el paso salió bien.
configure_default_shell() {
  local zsh_path current_shell current_user

  zsh_path="$(command -v zsh 2>/dev/null || true)"
  [[ -n "$zsh_path" ]] || {
    warn "Zsh no está instalado; el shell predeterminado se queda como estaba."
    return
  }
  # Sin esta línea en /etc/shells, chsh lo rechaza para un usuario sin privilegios (y
  # login/SDDM tratarían la cuenta como restringida). El paquete `zsh` la añade solo;
  # comprobarlo distingue "falta el paquete a medio instalar" de "no pude cambiarlo".
  grep -Fxq "$zsh_path" /etc/shells || {
    warn "$zsh_path no figura en /etc/shells; no puedo activarlo como shell predeterminado."
    return
  }

  current_user="$(id -un)"
  current_shell="$(getent passwd "$current_user" | cut -d: -f7)"
  if shell_de_login_es "$current_user" "$zsh_path"; then
    info "Zsh ya es el shell predeterminado de $current_user."
    return
  fi

  if (( ! CAMBIAR_SHELL )); then
    info "Se conserva el shell de inicio actual ($current_shell)."
    return
  fi

  info "Estableciendo Zsh como shell predeterminado de $current_user (shell actual: $current_shell) ..."
  sudo chsh -s "$zsh_path" "$current_user" || true
  if shell_de_login_es "$current_user" "$zsh_path"; then
    info "Zsh quedó como shell predeterminado de $current_user; surte efecto al volver a iniciar sesión."
    return
  fi
  warn "No se pudo cambiar el shell a Zsh (sigue siendo $current_shell). Ejecuta: chsh -s '$zsh_path'"
  }

  case "$MODO_INSTALACION" in
  solo-paquetes) info "Modo: solo instalar paquetes." ;;
  sin-paquetes) info "Modo: $( (( ACTUALIZAR )) && echo actualización || echo 'instalación completa') sin gestionar paquetes." ;;
  *) if (( ACTUALIZAR )); then info "Modo: actualización."; else info "Modo: instalación completa."; fi ;;
  esac
  echo

  # La contraseña, ahora y no a mitad: sudo_prime la mantiene viva hasta el final.
  sudo_prime
  if (( ASSUME_YES )) || [[ "$MODO_INSTALACION" == sin-paquetes ]]; then
    info "No hay más preguntas: puedes dejarlo trabajando."
  fi

  if [[ "$MODO_INSTALACION" != sin-paquetes ]]; then
  anotar_caches
  install_packages
  else
  info "Paquetes omitidos; no se comprobará su disponibilidad."
  fi

  if [[ "$MODO_INSTALACION" == solo-paquetes ]]; then
  esperar_descargas_de_fondo
  echo
  info "Instalación de paquetes terminada."
  resumen_degradado
  exit 0
  fi

  command -v git >/dev/null || die "git no está instalado."
  # Antes de tocar nada del shell (repo, symlinks, /etc): sin Rust no se instala. Al actualizar un
  # equipo que lo borró se espera a saber si hay algo que compilar (compilar_rust).
  (( ACTUALIZAR && BORRAR_RUST )) || asegurar_rust

  # --- 1. Clonar el repo bare (o reutilizar) ---
    if [ -d "$DOTGIT" ]; then
    # Existir no basta: un clon interrumpido (Ctrl+C, red caída) deja el directorio creado
    # pero sin repo dentro, y a partir de ahí TODAS las reejecuciones fallaban en el fetch
    # con "not a git repository" sin decir que la causa es un clon a medias.
    if git --git-dir="$DOTGIT" rev-parse --git-dir >/dev/null 2>&1; then
    info "Ya existe $DOTGIT; actualizaré el repositorio."
    else
      reservar_backup
      warn "$DOTGIT no es un repositorio Git válido; lo guardaré en $BACKUP."
      mv "$DOTGIT" "$BACKUP/gigishell-roto"
    fi
    fi
    if [ ! -d "$DOTGIT" ]; then
    info "Clonando $REPO_URL en $DOTGIT ..."
    # Sin esto, un clon fallido deja el directorio a medias y la siguiente ejecución
    # tropieza con él en vez de reintentar limpio.
    # blob:none: el checkout descarga solo los archivos que despliega, sin versiones antiguas.
    git clone --bare --filter=blob:none "$REPO_URL" "$DOTGIT" || {
      rm -rf "$DOTGIT"
      die "No se pudo clonar $REPO_URL. Comprueba la conexión y la URL y vuelve a ejecutar el instalador."
    }
    fi

    # refspec estándar para tener refs/remotes/origin/* y upstreams correctos
    gigishell config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"
    gigishell config status.showUntrackedFiles no
    # Reglas de ignore de $HOME: viven en GiGiShell/ para no ensuciar la raíz del usuario.
    gigishell config core.excludesFile "$GIGISHELL/gitignore-home"
    info "Fetch de origin ..."
    gigishell fetch --prune origin || die "Falló la actualización desde origin. Comprueba la conexión y vuelve a ejecutar el instalador."

    gigishell rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null \
    || die "La rama '$BRANCH' no existe en origin. Prueba con GIGISHELL_BRANCH=<rama>."

    # --- 2. Checkout/actualización con backup de conflictos ---
    # -B es importante al reutilizar el repo: un checkout normal de una rama
    # local existente no la avanza después del fetch y dejaría instalada una versión
    # antigua. La copia desplegada debe seguir exactamente origin/$BRANCH.
    #
    # PERO `-B` MUEVE EL PUNTERO DE LA RAMA. En una máquina ya instalada —que es el caso
    # normal al reejecutar el instalador— cualquier commit local que todavía no esté en
    # origin desaparece del historial: solo queda en el reflog, donde nadie lo va a buscar
    # porque nada avisa de que se perdió. Antes de tocar nada se comprueba y se deja una
    # etiqueta de rescate con un nombre que se puede volver a encontrar.
    if gigishell rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null; then
    commits_locales="$(gigishell rev-list --count "origin/$BRANCH..$BRANCH" 2>/dev/null || echo 0)"
    if [[ "$commits_locales" != 0 ]]; then
      rescate="gigishell-preinstall-$(date +%Y%m%d-%H%M%S)"
      gigishell tag "$rescate" "$BRANCH" >/dev/null 2>&1 || true
      warn "La rama local '$BRANCH' tiene $commits_locales commit(s) que no están en origin."
      gigishell log --oneline "origin/$BRANCH..$BRANCH" 2>/dev/null | sed 's/^/    /' >&2 || true
      warn "Los guardé en la etiqueta '$rescate'; recupéralos con: gigishell log $rescate"
    fi
    fi

    # Los ficheros rastreados que hayas modificado a mano podrían bloquear el checkout. Se
    # enumeran antes de actualizar para mostrar cuáles difieren del destino; solo se mueven
    # al backup los que realmente impidan el checkout.
    # Solo cuentan los que EXISTEN en $HOME: en una máquina nueva el diff da todo el árbol como
    # borrado y el aviso listaba cientos de ficheros que no se iban a respaldar porque no hay nada.
    modificados="$(gigishell diff --name-only "origin/$BRANCH" -- 2>/dev/null \
    | while IFS= read -r f; do [[ -e "$HOME/$f" || -L "$HOME/$f" ]] && printf '%s\n' "$f"; done || true)"
    if [[ -n "$modificados" ]]; then
    warn "Estos archivos difieren de origin/$BRANCH y podrían bloquear la actualización:"
    printf '%s\n' "$modificados" | sed 's/^/    /' >&2
    fi

    # Carpetas (relativas a $HOME) que mezclan imágenes del repo, en !PROPIOS-SHELL/, con las del
    # usuario. Git borra o reemplaza las ya presentes si se excluyen o si cambiaron en origin.
    # Una copia con enlaces duros (no ocupa espacio) permite devolverlos tal cual tras el
    # checkout. Si una ejecución anterior se interrumpió, su copia manda y se completa.
    CARPETAS_IMAGENES=(GiGiShell/Wallpapers .config/fastfetch/images)
    copia_imagenes() {   # GiGiShell/Wallpapers → ~/GiGiShell/.wallpapers-previos
      local nombre="${1##*/}"
      printf '%s\n' "$HOME/${1%/*}/.${nombre,,}-previos"
    }
    for carpeta in "${CARPETAS_IMAGENES[@]}"; do
      [[ -d "$HOME/$carpeta" ]] || continue
      copia="$(copia_imagenes "$carpeta")"
      mkdir -p "$copia"
      cp -al --update=none "$HOME/$carpeta/." "$copia/" \
        || die "No pude proteger las imágenes de $HOME/$carpeta; no las he tocado."
    done

    # Las imágenes llevan skip-worktree (se pone tras el checkout) para no salir en `status`. Se
    # retira de las que existen en disco: con ella, el checkout fallaría si cambiaron en origin.
    # Con la lista vacía no se llama a git: crearía un índice y el primer checkout no
    # desplegaría nada. A las ausentes no se les quita: contarían como borrados a mano.
    imagenes_marcadas=()
    while IFS= read -r -d '' f; do
      [[ -e "$HOME/$f" || -L "$HOME/$f" ]] && imagenes_marcadas+=("$f")
    done < <(gigishell -C "$HOME" ls-files -z -- "${CARPETAS_IMAGENES[@]}" 2>/dev/null)
    if (( ${#imagenes_marcadas[@]} )); then
      printf '%s\0' "${imagenes_marcadas[@]}" \
        | gigishell -C "$HOME" update-index -z --no-skip-worktree --stdin
    fi

    # Excluir las imágenes, docs/ y lo de desarrollo del checkout, o volver a incluirlas si antes se rechazaron.
    if (( ! FONDOS || ! FASTFETCH_IMAGENES || ! DESARROLLO || ! DOCS )); then
      mkdir -p "$DOTGIT/info"
      {
        echo '/*'
        (( FONDOS )) || echo '!/GiGiShell/Wallpapers/'
        (( FASTFETCH_IMAGENES )) || echo '!/.config/fastfetch/images/'
        (( DESARROLLO )) || printf '%s\n' '!/GiGiShell/tests/' '!/.github/'
        (( DOCS )) || echo '!/GiGiShell/docs/'
      } > "$SPARSE"
      gigishell config core.sparseCheckout true
    elif grep -qs '^!' "$SPARSE"; then
      printf '%s\n' '/*' > "$SPARSE"
    fi

    info "Actualizando los archivos desde origin/$BRANCH ..."
    # Preparar los posibles bloqueos antes del checkout, usando listas NUL de Git en vez
    # de interpretar el mensaje traducible del error. Se contemplan cambios rastreados,
    # archivos sin seguimiento y enlaces rotos, incluidos los ignorados por Git. Se
    # consultan solo las rutas de destino, sin recorrer todo HOME buscando ignorados.
    declare -A cambios_destino=() cambios_locales=() archivos_actuales=() bloqueos_checkout=() bloqueos_ignorados=()
    archivos_destino_lista=() cambios_destino_lista=() cambios_locales_lista=() archivos_actuales_lista=()
    mapfile -d '' -t archivos_destino_lista < <(gigishell ls-tree -r -z --name-only "origin/$BRANCH" 2>/dev/null)
    mapfile -d '' -t archivos_actuales_lista < <(gigishell ls-files -z 2>/dev/null)
    for f in "${archivos_actuales_lista[@]}"; do archivos_actuales["$f"]=1; done
    if gigishell rev-parse --verify HEAD >/dev/null 2>&1; then
    mapfile -d '' -t cambios_destino_lista < <(gigishell diff --name-only --no-renames -z HEAD "origin/$BRANCH" -- 2>/dev/null)
    mapfile -d '' -t cambios_locales_lista < <(gigishell diff --name-only --no-renames -z HEAD -- 2>/dev/null)
    for f in "${cambios_destino_lista[@]}"; do cambios_destino["$f"]=1; done
    for f in "${cambios_locales_lista[@]}"; do cambios_locales["$f"]=1; done
    fi
    for f in "${!cambios_locales[@]}"; do
    [[ -n "${cambios_destino[$f]:-}" ]] && bloqueos_checkout["$f"]=1
    done
    for f in "${archivos_destino_lista[@]}"; do
    if [[ -z "${archivos_actuales[$f]:-}" && ( -e "$HOME/$f" || -L "$HOME/$f" ) ]]; then
      bloqueos_checkout["$f"]=1
      gigishell check-ignore -q -- "$f" 2>/dev/null && bloqueos_ignorados["$f"]=1
    fi
    padre="$f"
    while [[ "$padre" == */* ]]; do
      padre="${padre%/*}"
        if [[ -z "${archivos_actuales[$padre]:-}" && ( -e "$HOME/$padre" || -L "$HOME/$padre" ) && ( ! -d "$HOME/$padre" || -L "$HOME/$padre" ) ]]; then
          bloqueos_checkout["$padre"]=1
          gigishell check-ignore -q -- "$padre" 2>/dev/null && bloqueos_ignorados["$padre"]=1
        fi
    done
    done

    # Git puede sobrescribir sin error algunos archivos ignorados que origin empieza a
    # versionar. Copiamos esas rutas antes del checkout, aunque Git no las anuncie como
    # conflicto; al copiar, un fallo ajeno no aparta el archivo de su sitio.
    for f in "${!bloqueos_ignorados[@]}"; do
    [[ -e "$HOME/$f" || -L "$HOME/$f" ]] || continue
    [[ -f "$HOME/$f" || -L "$HOME/$f" ]] || continue
    reservar_backup
    mkdir -p "$BACKUP/$(dirname "$f")"
    cp -a -- "$HOME/$f" "$BACKUP/$f" \
      || die "No pude respaldar el archivo ignorado que coincide con origin: $HOME/$f"
    echo "  Copia de seguridad (archivo ignorado): $f"
    unset 'bloqueos_checkout[$f]'
    done

    if ! checkout_error="$(LC_ALL=C gigishell checkout -B "$BRANCH" "origin/$BRANCH" 2>&1)"; then
    if [[ "$checkout_error" != *"would be overwritten by checkout"* \
       && "$checkout_error" != *"would lose untracked files"* ]]; then
      printf '%s\n' "$checkout_error" >&2
      die "Falló git checkout por un motivo distinto de un conflicto de archivos; no moví ningún archivo."
    fi
    respaldados=0
    for f in "${!bloqueos_checkout[@]}"; do
      [[ -e "$HOME/$f" || -L "$HOME/$f" ]] || continue
      reservar_backup
      mkdir -p "$BACKUP/$(dirname "$f")"
      mv "$HOME/$f" "$BACKUP/$f"
      echo "  Copia de seguridad: $f"
      respaldados=$((respaldados + 1))
    done
    # Si el estado de Git no explica el fallo, no se mueve nada a ciegas ni se repite
    # el checkout: se conserva el mensaje original para distinguir permisos, disco, etc.
    if ((respaldados == 0)); then
      printf '%s\n' "$checkout_error" >&2
      die "Falló git checkout y no pude identificar archivos bloqueantes. 'gigishell status' oculta archivos sin seguimiento por configuración; comprueba también 'gigishell status --untracked-files=normal'."
    fi
    warn "Se respaldaron $respaldados archivo(s) que impedían actualizar la rama. Copias en: $BACKUP."
    LC_ALL=C gigishell checkout -B "$BRANCH" "origin/$BRANCH" \
      || die "Git sigue sin poder actualizar los archivos; revisa $BACKUP."
    fi
    gigishell branch --set-upstream-to="origin/$BRANCH" "$BRANCH" >/dev/null 2>&1 || true
    # La respuesta rápida se retiró. Una copia sin seguimiento puede quedar de una
    # instalación anterior y sigue entrando en el árbol de fuentes de notificaciones.
    respuesta_antigua="GiGiShell/ags/modulos/notificaciones/panel/item/Respuesta.tsx"
    if [[ -f "$HOME/$respuesta_antigua" || -L "$HOME/$respuesta_antigua" ]] &&
      ! gigishell ls-files --error-unmatch -- "$respuesta_antigua" >/dev/null 2>&1; then
      reservar_backup
      mkdir -p "$BACKUP/$(dirname "$respuesta_antigua")"
      mv -- "$HOME/$respuesta_antigua" "$BACKUP/$respuesta_antigua" \
        || die "No pude respaldar el fichero obsoleto: $HOME/$respuesta_antigua"
      info "Copia de seguridad (archivo obsoleto): $BACKUP/$respuesta_antigua"
    fi
    for carpeta in "${CARPETAS_IMAGENES[@]}"; do
      mkdir -p "$HOME/$carpeta"
      copia="$(copia_imagenes "$carpeta")"
      [[ -d "$copia" ]] || continue
      cp -alf "$copia/." "$HOME/$carpeta/" \
        || die "No pude devolver todas las imágenes a $HOME/$carpeta; están en $copia."
      rm -rf -- "$copia"
    done
    # Sin esta clave, con sparse-checkout git retira la marca a las imágenes presentes en disco.
    gigishell config sparse.expectFilesOutsideOfPatterns true
    gigishell -C "$HOME" ls-files -z -- "${CARPETAS_IMAGENES[@]}" \
      | gigishell -C "$HOME" update-index -z --skip-worktree --stdin \
      || warn "No pude ocultar los cambios de las imágenes en 'gigishell status'."
    info "Dotfiles en su lugar (rama $BRANCH)."

  # --- 3. Symlinks de GiGiShell (respaldando lo que estorbe) ---
    LINK="$GIGISHELL/bin/link.sh"
    if [ -x "$LINK" ]; then
    info "Creando enlaces simbólicos de GiGiShell ..."
    # LINK_BASES_DIFERIDAS: las bases de /etc/xdg las instala el paso 4; aquí todavía no
    # pueden estar, y que link.sh las diera por fallo abortaba la instalación antes de llegar.
    if (( BACKUP_RESERVADO )); then
      LINK_BASES_DIFERIDAS=1 LINK_BACKUP="$BACKUP" bash "$LINK" --force || die "No se pudieron crear todos los enlaces. Revisa los mensajes anteriores."
    else
      LINK_BASES_DIFERIDAS=1 bash "$LINK" --force || die "No se pudieron crear todos los enlaces. Revisa los mensajes anteriores."
    fi
    else
    die "No encontré $LINK. El repositorio no contiene GiGiShell/bin/link.sh."
    fi

  # --- 4. Ficheros de sistema (/etc) ---
    # Los archivos de sistema se instalan aquí, justo detrás de los enlaces simbólicos.
    # Solo dependen del checkout ($HOME/GiGiShell/system) y de sudo.
    # NO se symlinkean, se copian: udev y systemd leen /etc antes de que $HOME esté montado, y
    # apuntar /etc a un directorio escribible por el usuario sería una escalada silenciosa.
    # Sin este paso la instalación arranca igual, pero con dos fallos mudos:
    #   • sin la regla udev, una copia a un USB "termina" con cientos de MB aún en RAM y retirar
    #     el pendrive pierde los datos de verdad (ver docs/hyprland-modulos/usb/README.md);
    #   • sin i2c-dev no existen los nodos /dev/i2c-*, así que ddcutil no ve el monitor y el
    #     slider de brillo desaparece en un sobremesa (en un portátil da igual: usa sysfs).
    SYSTEM_DIR="$GIGISHELL/system"
    # shellcheck source=bin/config-xdg.sh
    source "$GIGISHELL/bin/config-xdg.sh"
    # shellcheck source=bin/rutas-servicios.sh
    source "$GIGISHELL/bin/rutas-servicios.sh"
    # shellcheck source=bin/rutas-guardadas.sh
    source "$GIGISHELL/bin/rutas-guardadas.sh"
    cargar_rutas_servicios
    directorios_sudoers=()
    if [ -d "$SYSTEM_DIR" ] && command -v sudo >/dev/null; then
    info "Instalando la configuración en las rutas de cada servicio ..."
    # Con --sin-paquetes no se pasó por install_packages, así que sudo no está
    # precalentado y el primer `sudo install` abriría un prompt de contraseña en mitad del
    # paso. Es idempotente: si ya hay credencial válida, no hace nada.
    sudo_prime
    mapfile -t directorios_sudoers < <(sudoers_buscar_directorios)
    generar_locale es_ES.UTF-8
    if [[ "$ANANICY_AGS" == si ]]; then
      instalar_regla_ananicy_ags "$SYSTEM_DIR/ananicy/gigishell-ags.rules"
    fi
    if destino="$(destino_servicio udev 99-gigishell-usb-writeback.rules "${RUTAS_PEDIDAS[udev]:-}")" &&
       udevadm verify "$SYSTEM_DIR/udev/99-gigishell-usb-writeback.rules" >/dev/null &&
       sudo install -Dm644 "$SYSTEM_DIR/udev/99-gigishell-usb-writeback.rules" "$destino"; then
      if servicio_ve_archivo udev "$destino"; then
        info "Regla de udev en $destino."
        sudo udevadm control --reload-rules \
          || warn "No pude recargar udev; la regla de USB se aplicará al reiniciar."
      else
        avisar_ruta_no_leida udev "$destino"
      fi
    else
      warn "No pude instalar la regla udev de USB. Instálala a mano (ver docs/hyprland-modulos/usb/README.md)."
    fi
    if destino="$(destino_servicio modulos i2c-dev.conf "${RUTAS_PEDIDAS[modulos]:-}")" &&
       sudo install -Dm644 "$SYSTEM_DIR/modules-load.d/i2c-dev.conf" "$destino"; then
      if modulos_lee_i2c_dev "$destino"; then
        info "Configuración de i2c-dev en $destino."
      else
        avisar_ruta_no_leida modulos "$destino"
      fi
      # modules-load.d solo actúa en el arranque: cargarlo ahora evita tener que reiniciar
      # para que el brillo por DDC/CI funcione ya en esta sesión.
      sudo modprobe i2c-dev || warn "No pude cargar i2c-dev ahora; se cargará al reiniciar."
    else
      warn "No pude instalar i2c-dev.conf; el brillo por DDC/CI no funcionará hasta hacerlo."
    fi
    # Instala las bases ausentes y actualiza las que pusimos nosotros. Una ajena o editada
    # pertenece al usuario o administrador: se conserva y se avisa.
    bases_xdg_ok=1
    for base_xdg in kdeglobals mimeapps.list; do
      servicio_xdg=kde
      [[ "$base_xdg" == mimeapps.list ]] && servicio_xdg=mime
      pedida="${RUTAS_PEDIDAS[$servicio_xdg]:-}"
      if [[ -n "$pedida" ]]; then
        activa="$pedida/$base_xdg"
        [[ -f "$activa" ]] || activa=
      else
        activa="$(xdg_buscar_config_global "$base_xdg")" || activa=
      fi
      if [[ -n "$activa" ]]; then
        if ! cmp -s "$GIGISHELL/$base_xdg" "$activa"; then
          if ! base_xdg_es_nuestra "$activa" "$base_xdg"; then
            info "$activa no es una base de GiGiShell o está editada; la conservo. Para usar la nuestra: sudo install -Dm644 $GIGISHELL/$base_xdg $activa"
          elif destino="$(destino_servicio "$servicio_xdg" "$base_xdg" "$pedida")" &&
               sudo install -Dm644 "$GIGISHELL/$base_xdg" "$destino"; then
            info "Base de escritorio actualizada en $destino."
          else
            warn "No pude actualizar la base $activa."
          fi
        fi
        if ! servicio_ve_archivo "$servicio_xdg" "$activa"; then
          bases_xdg_ok=0
          avisar_ruta_no_leida "$servicio_xdg" "$activa"
        fi
        continue
      fi
      if ! destino="$(destino_servicio "$servicio_xdg" "$base_xdg" "$pedida")" ||
         [[ -e "$destino" || -L "$destino" ]] ||
         ! sudo install -Dm644 "$GIGISHELL/$base_xdg" "$destino"; then
        bases_xdg_ok=0
        warn "No pude instalar la base global $base_xdg."
      elif ! servicio_ve_archivo "$servicio_xdg" "$destino"; then
        bases_xdg_ok=0
        avisar_ruta_no_leida "$servicio_xdg" "$destino"
      else
        info "Base de escritorio en $destino."
      fi
    done
    # Segunda pasada para retirar enlaces viejos que esperaban a las bases del sistema.
    (( bases_xdg_ok )) && { bash "$GIGISHELL/bin/link.sh" >/dev/null 2>&1 || true; }
    # Botón de encendido: se lo cedemos a Hyprland. Sin esto logind lo maneja él
    # (HandlePowerKey=poweroff de fábrica), a nivel de asiento y sin pasar por el
    # compositor, así que el bind se ejecuta pero el apagado de logind lo tapa y la
    # acción elegida en Ajustes > Energía no se nota nunca (fallo mudo).
    if destino="$(destino_servicio logind 99-gigishell-powerkey.conf "${RUTAS_PEDIDAS[logind]:-}")" &&
       sudo install -Dm644 "$SYSTEM_DIR/logind.conf.d/99-gigishell-powerkey.conf" "$destino"; then
      if logind_lee_powerkey "$destino"; then
        info "logind lee HandlePowerKey=ignore desde $destino."
        # `reload` y no `restart`: reiniciar logind puede llevarse la sesión por delante.
        sudo systemctl reload systemd-logind \
          || warn "No pude recargar systemd-logind; el botón de encendido usará la acción de logind hasta reiniciar."
      elif ! servicio_ve_archivo logind "$destino"; then
        avisar_ruta_no_leida logind "$destino"
      else
        warn "No pude confirmar que logind lea nuestro HandlePowerKey=ignore; comprueba el orden con 'systemd-analyze cat-config systemd/logind.conf'."
      fi
    else
      warn "No pude instalar la configuración del botón de encendido para logind."
    fi
    # TLP: perfiles conmutables Normal/Ahorro. Solo si TLP está instalado (en un
    # equipo sin TLP la función queda oculta en Ajustes > Energía). Todo lo que toca
    # root es root-owned: helper en /usr/local/bin, perfiles en /etc/gigishell/tlp, y la
    # regla sudoers acotada al comando exacto. NO se toca /etc/tlp.conf aquí: eso lo
    # hace el helper cuando el usuario elige un perfil.
    if (( TLP_HABILITADO )) && command -v tlp >/dev/null 2>&1; then
      if [[ "$MODO_INSTALACION" == sin-paquetes ]]; then
        for conflicto in power-profiles-daemon.service tuned.service auto-cpufreq.service; do
          systemctl is-enabled --quiet "$conflicto" 2>/dev/null ||
            systemctl is-active --quiet "$conflicto" 2>/dev/null || continue
          info "Desactivando $conflicto para usar TLP."
          sudo systemctl disable --now "$conflicto" \
            || warn "No se pudo desactivar $conflicto; puede competir con TLP."
        done
      fi
      # El helper se ejecuta como root y confía en los perfiles y active de este
      # directorio. Aseguramos dueño y permisos incluso si ya existía con permisos
      # demasiado abiertos; install -D por sí solo no corrige los directorios existentes.
      if sudo install -d -o root -g root -m755 /etc/gigishell /etc/gigishell/tlp \
        && sudo install -Dm755 "$SYSTEM_DIR/tlp/gigishell-tlp-apply.sh" /usr/local/bin/gigishell-tlp-apply \
        && sudo install -Dm644 "$SYSTEM_DIR/tlp/normal.conf" /etc/gigishell/tlp/normal.conf \
        && sudo install -Dm644 "$SYSTEM_DIR/tlp/ahorro.conf" /etc/gigishell/tlp/ahorro.conf; then
        if ! instalar_regla_sudoers "$SYSTEM_DIR/tlp/sudoers-gigishell-tlp" gigishell-tlp \
          "el cambio de perfil de energía pedirá contraseña."; then
          retirar_permiso_tlp
        fi
      else
        warn "No pude asegurar el directorio o instalar los perfiles TLP; no instalo el permiso sudoers."
        retirar_permiso_tlp
      fi
    else
      info "TLP no está instalado; instala 'tlp' y vuelve a ejecutar bash ~/GiGiShell/install.sh para configurar los perfiles de energía."
      retirar_permiso_tlp
    fi
    # Cámara: interruptor "Cámara bloqueada" de QuickSettings y de Ajustes > Cámara. Mismo
    # esquema que TLP y ClamAV (helper root-owned + regla sudoers acotada a los verbos exactos)
    # porque los nodos /dev/video* son de root:video y quien decide sus permisos es udev. Sin
    # esto el interruptor no se pinta; el resto de la sección de cámara (controles, vista previa,
    # detector de uso) funciona igual, que por eso no va condicionado a ningún paquete.
    sudo install -Dm755 "$SYSTEM_DIR/camara/gigishell-camara.sh" /usr/local/bin/gigishell-camara \
      || warn "No pude instalar el script auxiliar de cámara; no aparecerá el interruptor de bloqueo."
    instalar_regla_sudoers "$SYSTEM_DIR/camara/sudoers-gigishell-camara" gigishell-camara \
      "bloquear la cámara pedirá contraseña." || true
    # Teclado: interruptor "F1–F12 como teclas de función" de Ajustes > Dispositivos > Teclado, para
    # los teclados que coge hid_apple (Apple y clónicos SONiX con su ID). Mismo esquema que la
    # cámara: el parámetro del módulo y /etc/modprobe.d son de root. Sin esto la fila no se pinta.
    sudo install -Dm755 "$SYSTEM_DIR/teclado/gigishell-teclado-fn.sh" /usr/local/bin/gigishell-teclado-fn \
      || warn "No pude instalar el script auxiliar del teclado; no aparecerá el ajuste de F1–F12."
    instalar_regla_sudoers "$SYSTEM_DIR/teclado/sudoers-gigishell-teclado-fn" gigishell-teclado-fn \
      "cambiar el modo de F1–F12 pedirá contraseña." || true
    # ClamAV: botón "Actualizar firmas" de Ajustes > Seguridad > Antivirus. Mismo esquema que TLP
    # (helper root-owned + regla sudoers acotada al comando exacto) porque /var/lib/clamav es de
    # `clamav` y detener/iniciar/deshabilitar el servicio es de root. Sin esto el botón no se pinta;
    # la actualización sigue pudiendo hacerse a mano con `sudo freshclam`.
    if command -v freshclam >/dev/null 2>&1; then
      sudo install -Dm755 "$SYSTEM_DIR/clamav/gigishell-clamav-update.sh" /usr/local/bin/gigishell-clamav-update \
        || warn "No pude instalar el script auxiliar de ClamAV; no aparecerá el botón de firmas en Ajustes."
      instalar_regla_sudoers "$SYSTEM_DIR/clamav/sudoers-gigishell-clamav" gigishell-clamav \
        "actualizar las firmas pedirá contraseña." || true
    else
      info "ClamAV no está instalado; instala 'clamav' y vuelve a ejecutar bash ~/GiGiShell/install.sh para configurar las firmas."
    fi
    # Limpieza de disco: Ajustes > Almacenamiento > Liberar espacio. Tercer helper con el mismo
    # esquema (root-owned + sudoers acotado), y aquí el NOPASSWD es lo que hace posible la
    # AUTOLIMPIEZA desatendida: un diálogo de contraseña que aparece solo, de madrugada, no lo lee
    # nadie. Por eso el helper solo expone verbos cuyo efecto se regenera (caché de pacman, journal,
    # /var/tmp, huérfanos); vaciar la caché entera y borrar instantáneas siguen pidiendo contraseña
    # por pkexec desde su botón. Sin esto, esas limpiezas salen como "falta el ayudante" en la UI y
    # el resto (todo lo que vive bajo $HOME) sigue funcionando.
    sudo install -Dm755 "$SYSTEM_DIR/limpieza/gigishell-limpieza.sh" /usr/local/bin/gigishell-limpieza \
      || warn "No pude instalar el script auxiliar de limpieza; el sistema pedirá instalarlo al liberar espacio."
    instalar_regla_sudoers "$SYSTEM_DIR/limpieza/sudoers-gigishell-limpieza" gigishell-limpieza \
      "la autolimpieza quedará limitada a tu carpeta personal (sin caché de pacman ni journal)." || true
    else
    warn "No puedo configurar los archivos de /etc (falta sudo o $SYSTEM_DIR); el brillo DDC/CI y la escritura a USB quedarán sin configurar."
    fi

  # La descarga de firmas es un paso independiente del resto de la configuración de /etc.
  # Este bloque no depende de que se ejecute antes otra configuración del sistema.
  if command -v freshclam >/dev/null 2>&1 \
  && command -v sudo >/dev/null 2>&1 \
  && [[ ! -x /usr/local/bin/gigishell-clamav-update ]] \
  && [[ -r "$GIGISHELL/system/clamav/gigishell-clamav-update.sh" ]]; then
  sudo_prime
  sudo install -Dm755 "$GIGISHELL/system/clamav/gigishell-clamav-update.sh" \
    /usr/local/bin/gigishell-clamav-update \
    || warn "No se pudo instalar el actualizador de ClamAV; no se descargarán las firmas."
  instalar_regla_sudoers "$GIGISHELL/system/clamav/sudoers-gigishell-clamav" \
    gigishell-clamav "actualizar las firmas pedirá contraseña." || true
  fi
  if ! command -v freshclam >/dev/null 2>&1; then
    CLAMAV_ESTADO="no_disponible"
    info "ClamAV no está instalado; omito la descarga de firmas."
    elif ! command -v sudo >/dev/null 2>&1; then
    CLAMAV_ESTADO="no_disponible"
    warn "No se encuentra sudo; no se pueden actualizar las firmas de ClamAV."
    elif [[ ! -x /usr/local/bin/gigishell-clamav-update ]]; then
    CLAMAV_ESTADO="no_disponible"
    warn "No se encuentra el actualizador de ClamAV; vuelve a ejecutar bash ~/GiGiShell/install.sh para instalarlo."
    elif compgen -G '/var/lib/clamav/daily.c?d' >/dev/null &&
    [[ -n "$(find /var/lib/clamav -maxdepth 1 -name 'daily.c?d' -mtime -1 -print -quit 2>/dev/null)" ]]; then
    CLAMAV_ESTADO="al_dia"
    info "Las firmas de ClamAV ya están al día; no es necesario descargarlas."
    elif (( ACTUALIZAR )) && compgen -G '/var/lib/clamav/daily.c?d' >/dev/null; then
    CLAMAV_ESTADO="al_dia"
    info "Las firmas de ClamAV se actualizan aparte (Ajustes > Seguridad > Antivirus); no las descargo ahora."
    else
    # Se lanzan en segundo plano porque ningún paso intermedio depende de ellas.
    # Se recogen en `esperar_descargas_de_fondo`, antes de la validación final.
    # sudo -n evita que un proceso en segundo plano se quede esperando una contraseña.
    sudo_prime
    info "Descargando la base de firmas de ClamAV en segundo plano (~200 MB) ..."
    sudo -n /usr/local/bin/gigishell-clamav-update update >/dev/null 2>&1 &
    CLAMAV_PID=$!
    CLAMAV_ESTADO="descargando"
    fi

  if [[ "$INSTALL_HIBERNATION" == 1 ]]; then
  # --- Hibernación ---
  #
  # Va APARTE del paso `sistema`: crea un fichero de varios GiB y modifica el arranque, por
  # eso se ejecuta únicamente tras consentimiento explícito.
  #
  # Sin este paso, el tiempo de hibernación de Ajustes > Pantalla > Suspensión sale apagado con
  # su motivo ("sin swap o sin resume"), que es la degradación que se busca: visible, no muda.
  SYSTEM_DIR="$GIGISHELL/system"
  if [ -d "$SYSTEM_DIR/hibernacion" ] && command -v sudo >/dev/null; then
    sudo_prime
    info "Preparando la hibernación (swapfile + resume= + NVIDIA). Esto tarda un rato ..."
    if sudo bash "$SYSTEM_DIR/hibernacion/gigishell-hibernacion-setup.sh" "${RUTAS_PEDIDAS[sudoers]:-}"; then
      HIBERNACION_LISTA=1
    else
      warn "No pude preparar la hibernación. El resto de la instalación sigue; revisa la salida de arriba."
    fi
  else
    warn "No puedo configurar la hibernación (falta sudo o $SYSTEM_DIR/hibernacion)."
  fi
  fi

  # --- SDDM: configuración + activación como gestor de sesión ---
    #
    # Son DOS cosas distintas y cada una falla en silencio por su lado:
    #
    #   • La configuración (/etc/sddm.conf.d/zz-gigishell.conf): autologin en Hyprland,
    #     tema del saludador y rango de usuarios. Sin ella SDDM arranca igual, con su
    #     aspecto de fábrica y pidiendo contraseña — molesto, no roto.
    #
    #   • La ACTIVACIÓN, que en systemd ES UN SYMLINK:
    #       /etc/systemd/system/display-manager.service -> /usr/lib/systemd/system/sddm.service
    #     Lo crea `systemctl enable sddm.service`, porque la unidad declara
    #     `Alias=display-manager.service`. Sin ese enlace no hay ningún error: el equipo
    #     arranca hasta un TTY y ahí se queda. Todo lo que instalan los pasos anteriores
    #     está bien y nada lo lanza. Por eso este paso comprueba el enlace DESPUÉS de
    #     activar, en vez de fiarse del código de salida de systemctl.
    #
    # Igual que los ficheros de /etc del paso anterior, la config NO se symlinkea a
    # ~/GiGiShell: SDDM la lee como root y antes de que exista sesión de usuario, y apuntar
    # /etc a un directorio escribible por el usuario sería una escalada silenciosa. Se
    # materializa desde la plantilla system/sddm/zz-gigishell.conf.in sustituyendo los campos
    # que son de cada máquina (usuario, sesión, tema, método de entrada).
    #
    # EL NOMBRE ES "zz-" A PROPÓSITO, no es un capricho: conf.d se lee en orden alfabético
    # y gana el último, y los dígitos van ANTES que las letras. El nombre anterior
    # (99-gigios.conf) quedaba por delante de los restos de HyDE (the_hyde_project.conf) y
    # los dejaba a ELLOS mandando, en silencio. Ver la cabecera de la plantilla.
    SDDM_DESTINO="$(destino_servicio sddm zz-gigishell.conf "${RUTAS_PEDIDAS[sddm]:-}")" || SDDM_DESTINO=
    SDDM_PLANTILLA="$GIGISHELL/system/sddm/zz-gigishell.conf.in"
    # Restos de instalaciones anteriores de GiGiShell con el nombre malo. No se deja: dos
    # ficheros nuestros con valores distintos es exactamente el enredo que cuesta una tarde.
    SDDM_DESTINO_VIEJO=/etc/sddm.conf.d/99-gigios.conf
    # El drop-in de antes del renombrado del proyecto (GiGiOS -> GiGiShell). Se lee para
    # conservar el autologin que el usuario tuviera y se retira igual que el anterior.
    SDDM_DESTINO_GIGIOS=/etc/sddm.conf.d/zz-gigios.conf

    # Último valor no comentado de una clave en un .conf de SDDM. Vale para comprobar si
    # /etc/sddm.conf —que tiene MÁS precedencia que todo /etc/sddm.conf.d/, ver
    # `man 5 sddm.conf`— nos está pisando lo que acabamos de escribir.
    sddm_valor() {
    [[ -r "$1" ]] || return 0
    awk -F= -v clave="$2" '
      /^[[:space:]]*[#;]/ { next }
      {
        campo = $1
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", campo)
        if (campo == clave) {
          sub(/^[^=]*=/, "")
          gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)
          valor = $0
        }
      }
      END { print valor }
    ' "$1" 2>/dev/null
    }

    if ! command -v sudo >/dev/null; then
    warn "No puedo configurar SDDM (falta sudo); el equipo podría arrancar en una consola sin gestor de sesión."
    elif [ ! -r "$SDDM_PLANTILLA" ]; then
    warn "Falta $SDDM_PLANTILLA; no configuro SDDM."
    elif ! pacman -Qq sddm >/dev/null 2>&1 && ! command -v sddm >/dev/null 2>&1; then
    warn "SDDM no está instalado; no lo configuro ni lo activo. Instala sddm y vuelve a ejecutar bash ~/GiGiShell/install.sh."
    else
    info "Configurando SDDM ..."
    sudo_prime

    # Sesión: el .desktop que SDDM le pasará a autologin. /usr/local/share tiene
    # prioridad sobre /usr/share (es donde caen las sesiones instaladas a mano), y es el
    # orden en que las lee el propio SDDM. Si no hay ninguna, el campo se deja VACÍO en
    # vez de inventarse un nombre: un Session= que no existe deja el autologin fallando
    # en bucle contra el saludador, que es peor que no tenerlo.
    SDDM_SESION=""
    for _dir in /usr/local/share/wayland-sessions /usr/share/wayland-sessions; do
      if [ -r "$_dir/hyprland.desktop" ]; then SDDM_SESION=hyprland.desktop; break; fi
    done
    [ -n "$SDDM_SESION" ] \
      || warn "No encontré hyprland.desktop en wayland-sessions; SDDM arrancará sin sesión predefinida."

    # --- El tema del saludador ---
    # Se INSTALA aquí, desde system/sddm/tema/ (variante jake_the_dog de
    # sddm-astronaut-theme; ver system/sddm/tema/README.md). Se COPIA a
    # /usr/share/sddm/themes/gigishell y no se symlinkea a ~/GiGiShell por la misma razón que
    # la configuración: el greeter corre como el usuario `sddm`, antes de que exista
    # ninguna sesión, y /home puede ni estar montado todavía (LUKS, disco aparte). Un
    # tema ilegible no da error — SDDM cae a su aspecto de fábrica y ya.
    SDDM_TEMA_ORIGEN="$GIGISHELL/system/sddm/tema"
    SDDM_TEMA_DESTINO=/usr/share/sddm/themes/gigishell
    if [ -r "$SDDM_TEMA_ORIGEN/metadata.desktop" ]; then
      info "Instalando el tema de inicio de sesión en $SDDM_TEMA_DESTINO ..."
      # --delete: si una actualización quita un fichero del tema, el de la copia vieja
      # no puede quedarse (un Themes/*.conf huérfano confundiría al siguiente que mire).
      # rsync no está garantizado en un Arch pelado; sin él se prepara una copia temporal
      # y se sustituye el directorio solo después de comprobar que la copia está completa.
      if command -v rsync >/dev/null 2>&1; then
        sudo rsync -a --delete "$SDDM_TEMA_ORIGEN/" "$SDDM_TEMA_DESTINO/" \
          || warn "No se pudo copiar el tema de inicio de sesión; SDDM conservará el que tuviera."
      else
        # Preparar una copia completa al lado del destino antes de mover la versión
        # actual. Si el copiado falla, el tema anterior sigue intacto.
        _sddm_tema_tmp=""
        _sddm_tema_respaldo=""
        if sudo install -d -m755 /usr/share/sddm/themes; then
          _sddm_tema_tmp="$(sudo mktemp -d /usr/share/sddm/themes/.gigishell-nuevo.XXXXXX 2>/dev/null || true)"
        fi
        if [[ -n "$_sddm_tema_tmp" ]] && \
           sudo cp -a "$SDDM_TEMA_ORIGEN/." "$_sddm_tema_tmp/" && \
           sudo test -r "$_sddm_tema_tmp/metadata.desktop" && \
           sudo chmod -R a+rX "$_sddm_tema_tmp"; then
          if [[ -e "$SDDM_TEMA_DESTINO" || -L "$SDDM_TEMA_DESTINO" ]]; then
            _sddm_tema_respaldo="$(sudo mktemp -d /usr/share/sddm/themes/.gigishell-anterior.XXXXXX 2>/dev/null || true)"
            if [[ -n "$_sddm_tema_respaldo" ]] && \
               sudo rmdir "$_sddm_tema_respaldo" && \
               sudo mv "$SDDM_TEMA_DESTINO" "$_sddm_tema_respaldo"; then
              :
            else
              [[ -z "$_sddm_tema_respaldo" ]] || sudo rm -rf "$_sddm_tema_respaldo"
              sudo rm -rf "$_sddm_tema_tmp"
              _sddm_tema_tmp=""
            fi
          fi
          if [[ -n "$_sddm_tema_tmp" ]] && sudo mv "$_sddm_tema_tmp" "$SDDM_TEMA_DESTINO"; then
            [[ -z "$_sddm_tema_respaldo" ]] || sudo rm -rf "$_sddm_tema_respaldo"
          else
            if [[ -n "$_sddm_tema_respaldo" && ( -e "$_sddm_tema_respaldo" || -L "$_sddm_tema_respaldo" ) ]]; then
              sudo mv "$_sddm_tema_respaldo" "$SDDM_TEMA_DESTINO" || true
            fi
            [[ -z "$_sddm_tema_tmp" ]] || sudo rm -rf "$_sddm_tema_tmp"
            warn "No se pudo copiar el tema de inicio de sesión; SDDM conserva el que tuviera."
          fi
        else
          [[ -z "$_sddm_tema_tmp" ]] || sudo rm -rf "$_sddm_tema_tmp"
          warn "No se pudo preparar el tema de inicio de sesión; SDDM conserva el que tuviera."
        fi
      fi
      # Legible por el usuario `sddm`, que no es root: la copia hereda los permisos del
      # checkout y un umask restrictivo del usuario dejaría el tema sin leer.
      sudo chmod -R a+rX "$SDDM_TEMA_DESTINO" 2>/dev/null || true

      # La FUENTE va aparte, a /usr/share/fonts. El tema NO usa FontLoader: pide
      # Font="Thunderman" por nombre y quien la resuelve es fontconfig. Si no está
      # instalada en el sistema, Qt sustituye por la fuente por defecto y el saludador se
      # ve distinto SIN dar ningún error — el fallo aparece como "el tema no quedó igual".
      if [ -d "$SDDM_TEMA_ORIGEN/Fonts" ]; then
        if sudo install -d -m755 /usr/share/fonts/gigishell \
           && sudo install -m644 "$SDDM_TEMA_ORIGEN"/Fonts/* /usr/share/fonts/gigishell/; then
          # fc-cache actualiza el índice de fontconfig. Sin él la fuente está en disco
          # pero fc-match no la encuentra hasta el siguiente arranque.
          # El `|| true` NO es decorativo: con `set -e` esta línea es la última del
          # bloque, y sin fontconfig instalado (--sin-paquetes) el `command -v` falso
          # abortaría el instalador entero por no poder refrescar una caché de fuentes.
          { command -v fc-cache >/dev/null 2>&1 && sudo fc-cache -f >/dev/null 2>&1; } || true
        else
          warn "No se pudieron instalar las fuentes del tema en /usr/share/fonts/gigishell; la pantalla de inicio de sesión usará otra tipografía."
        fi
      fi
    else
      warn "No se encuentra $SDDM_TEMA_ORIGEN; no se instalará el tema de inicio de sesión."
    fi

    # Solo se fija si el directorio existe DE VERDAD tras el intento anterior. GiGiShell trae
    # su propio tema, así que no hay que caer a ninguno ajeno: aquí se listaban también
    # «Candy» y «sugar-candy», restos del instalador de HyDE que no pertenecen a ningún
    # paquete (`pacman -Qo` no los reconoce). Preferirlos era heredar el aspecto de otro
    # escritorio en cuanto el nuestro fallara al copiarse — mejor caer al tema empotrado
    # de SDDM, que al menos se ve como lo que es. Un Current= apuntando a un tema ausente
    # no da error: SDDM cae a ese tema empotrado y el aspecto cambia sin más.
    SDDM_TEMA=""
    if [ -d "$SDDM_TEMA_DESTINO" ]; then
      SDDM_TEMA=gigishell
    else
      info "El tema de GiGiShell no está en $SDDM_TEMA_DESTINO; la pantalla de inicio de sesión usará el aspecto predeterminado."
    fi

    # Teclado en pantalla: se fija SÓLO si el módulo QML está de verdad en el sistema.
    # InputMethod=qtvirtualkeyboard sin qt6-virtualkeyboard no degrada, ROMPE: el greeter
    # no llega a dibujarse y el equipo arranca a una pantalla negra, sin mensaje y sin
    # forma de entrar salvo por TTY. Vacío es «no fijes ninguno», que siempre funciona.
    SDDM_INPUTMETHOD=""
    for _qml in /usr/lib/qt6/qml /usr/lib/qt/qml /usr/lib64/qt6/qml; do
      if [ -d "$_qml/QtQuick/VirtualKeyboard" ]; then SDDM_INPUTMETHOD=qtvirtualkeyboard; break; fi
    done
    [ -n "$SDDM_INPUTMETHOD" ] \
      || info "qt6-virtualkeyboard no está instalado; la pantalla de inicio de sesión no tendrá teclado en pantalla."

    # Autologin: reproduce el comportamiento de esta máquina (entrar directo a Hyprland).
    # Se apaga con SDDM_AUTOLOGIN=0, y entonces el campo va vacío — que para SDDM es «no
    # hay autologin», no «autologin del usuario ''».
    #
    # Y ojo con REINSTALAR: esta misma clave la conmuta Ajustes > Cuenta > Inicio de
    # sesión (ags/servicios/sistema/autologin.ts). Volver a escribir aquí el valor
    # por defecto le desharía al usuario su decisión en silencio — no da ningún error,
    # simplemente el equipo vuelve a entrar solo (o a pedir contraseña) en el siguiente
    # arranque. Por eso, si SDDM_AUTOLOGIN no se pasó y ya existe nuestro fichero, manda
    # lo que el fichero diga; la variable sigue ganando siempre que se escriba.
    _sddm_quiere_autologin=$SDDM_AUTOLOGIN
    _sddm_previo="$SDDM_DESTINO"
    # Con una ruta recién elegida, lo que había está todavía donde lo lee SDDM.
    [ -r "$_sddm_previo" ] || _sddm_previo="$(archivo_visto_por_servicio sddm zz-gigishell.conf)" \
      || _sddm_previo="$SDDM_DESTINO_GIGIOS"
    if ((!SDDM_AUTOLOGIN_EXPLICITO)) && [ -r "$_sddm_previo" ]; then
      if [ -n "$(sddm_valor "$_sddm_previo" User)" ]; then _sddm_quiere_autologin=1; else _sddm_quiere_autologin=0; fi
      ((_sddm_quiere_autologin == SDDM_AUTOLOGIN)) \
        || info "Conservo el inicio automático como estaba ($( ((_sddm_quiere_autologin)) && echo activado || echo desactivado )); pásame SDDM_AUTOLOGIN=$SDDM_AUTOLOGIN para forzarlo."
    fi
    if ((_sddm_quiere_autologin)) && [ -n "$SDDM_SESION" ]; then
      SDDM_USUARIO="$(id -un)"
    else
      SDDM_USUARIO=""
      ((_sddm_quiere_autologin)) && info "Sin sesión detectada: dejo SDDM pidiendo usuario y contraseña."
    fi

    if _sddm_tmp="$(mktemp)"; then
      if sed -e "s/__GIGISHELL_USER__/$SDDM_USUARIO/" \
             -e "s/__GIGISHELL_SESSION__/$SDDM_SESION/" \
             -e "s/__GIGISHELL_INPUTMETHOD__/$SDDM_INPUTMETHOD/" \
             -e "s/__GIGISHELL_THEME__/$SDDM_TEMA/" \
             "$SDDM_PLANTILLA" > "$_sddm_tmp" \
         && [[ -n "$SDDM_DESTINO" ]] \
         && sudo install -Dm644 "$_sddm_tmp" "$SDDM_DESTINO"; then
        servicio_ve_archivo sddm "$SDDM_DESTINO" || avisar_ruta_no_leida sddm "$SDDM_DESTINO"
        info "Escrito $SDDM_DESTINO (autologin: ${SDDM_USUARIO:-no}, tema: ${SDDM_TEMA:-por defecto})."
        # Solo se borra el viejo DESPUÉS de que el nuevo esté en su sitio.
        for _sddm_viejo in "$SDDM_DESTINO_VIEJO" "$SDDM_DESTINO_GIGIOS"; do
          if [ -e "$_sddm_viejo" ]; then
            sudo rm -f "$_sddm_viejo" && info "Retirado $_sddm_viejo (nombre antiguo)."
          fi
        done
        # /etc/sddm.conf gana sobre TODO el directorio conf.d pese a lo que sugiere el
        # nombre. Si trae una de nuestras claves con otro valor, lo que acabamos de
        # escribir no se aplica y no hay forma de notarlo mirando el fichero correcto.
        # No se toca: es de la distribución, y borrarlo a espaldas del usuario podría
        # llevarse ajustes que no son nuestros.
        for _clave in User Session Current InputMethod Numlock; do
          _suyo="$(sddm_valor /etc/sddm.conf "$_clave")"
          case "$_clave" in
            User)        _nuestro="$SDDM_USUARIO" ;;
            Session)     _nuestro="$SDDM_SESION" ;;
            Current)     _nuestro="$SDDM_TEMA" ;;
            InputMethod) _nuestro="$SDDM_INPUTMETHOD" ;;
            Numlock)     _nuestro="on" ;;
          esac
          if [ -n "$_suyo" ] && [ "$_suyo" != "$_nuestro" ] && [ "$_suyo" != "${_nuestro%.desktop}" ]; then
            warn "/etc/sddm.conf fija $_clave=$_suyo y tiene más precedencia que $SDDM_DESTINO (donde vale '${_nuestro:-vacío}'): prevalece ese valor. Revísalo o quita esa línea."
          fi
        done
      else
        warn "No pude escribir ${SDDM_DESTINO:-la configuración de SDDM}; SDDM se queda con la configuración que hubiera."
      fi
      rm -f "$_sddm_tmp"
    else
      warn "No pude crear un temporal para la configuración de SDDM; la dejo como estaba."
    fi

    # --- Activación (el symlink display-manager.service) ---
    # SIN `--now`: levantar SDDM desde dentro de una sesión gráfica viva le pelea la VT
    # al compositor que ya está corriendo. Se activa para el próximo arranque.
    _dm="$(readlink -f /etc/systemd/system/display-manager.service 2>/dev/null || true)"
    if [ -n "$_dm" ] && [ "$(basename "$_dm")" != sddm.service ]; then
      warn "El gestor de sesión activo es $(basename "$_dm"), no SDDM; no se cambiará. Para usar SDDM: sudo systemctl enable -f sddm.service"
    elif [ -n "$_dm" ]; then
      info "SDDM ya está activado (display-manager.service -> $_dm)."
    else
      info "Activando SDDM como gestor de sesión ..."
      sudo systemctl enable sddm.service \
        || warn "Falló 'systemctl enable sddm.service'."
      # Se comprueba el ENLACE, no el código de salida: es el enlace lo que arranca el
      # escritorio, y quedarse sin él es la diferencia entre un equipo que entra en
      # Hyprland y uno que se para en un TTY.
      _dm="$(readlink -f /etc/systemd/system/display-manager.service 2>/dev/null || true)"
      if [ -n "$_dm" ] && [ "$(basename "$_dm")" = sddm.service ]; then
        info "OK: display-manager.service -> $(readlink /etc/systemd/system/display-manager.service)"
      else
        warn "SDDM no se activó: falta display-manager.service. El equipo arrancará en una consola; actívalo con: sudo systemctl enable sddm.service"
      fi
    fi
    fi

  GESTOS_ESTADO="fallido"
    # --- Entorno del MODO GESTOS por cámara ---
    #
    # Dos cosas que no pueden vivir en el repo: un venv de Python y un modelo de 7,8 MB.
    #
    # ── POR QUÉ UN VENV Y NO UN PAQUETE ────────────────────────────────────────────────
    # MediaPipe no está en los repos oficiales. En AUR hay dos, y ninguno sirve:
    # `python-mediapipe` compila contra `python-tensorflow` (build de horas) y
    # `python-mediapipe-bin` se quedó en la 0.10.32. La rueda de PyPI (1.0.1) sí funciona
    # con el Python 3.14 de Arch — comprobado antes de escribir esto — pero `pip` al sistema
    # está prohibido en Arch (PEP 668, `externally-managed-environment`) y saltárselo con
    # --break-system-packages es exactamente lo que su nombre dice.
    #
    # `--system-site-packages` para reaprovechar `python-numpy` y `python-opencv`, que sí son
    # paquetes del sistema: sin él, pip se bajaría su propia copia de OpenCV (~90 MB) y
    # tendríamos dos, con la de pip ganando por orden de búsqueda.
    #
    # ── EL VENV MUERE CON CADA ACTUALIZACIÓN MAYOR DE PYTHON, Y HAY QUE DECIRLO ────────
    # Un venv guarda la versión de Python con la que se creó. Cuando Arch pase a 3.15, este
    # venv apuntará a un intérprete que ya no existe y el modo dejará de arrancar. No es un
    # fallo mudo —`gestos.sh` avisa con el motivo y Ajustes lo enseña— pero la solución es
    # rehacerlo: `bash ~/GiGiShell/install.sh`. Por eso el paso BORRA un venv roto en vez
    # de intentar repararlo.
    GESTOS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gigishell/gestos"
    GESTOS_MODELO="$GESTOS_DIR/hand_landmarker.task"
    GESTOS_VENV="$GESTOS_DIR/venv"
    # URL oficial de Google para el modelo del Hand Landmarker (variante float16, la que
    # recomiendan para CPU). No se versiona en el repo: son 7,8 MB de binario que git
    # guardaría entero en cada cambio, y el repo no tiene ningún otro blob.
    GESTOS_URL="https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"

    mkdir -p "$GESTOS_DIR"

    # El venv se rehace si ya no sirve (ver arriba y venv_sirve).
    if [ -d "$GESTOS_VENV" ] && ! venv_sirve "$GESTOS_VENV"; then
    warn "El entorno de gestos era de otra versión de Python; lo rehago."
    rm -rf "$GESTOS_VENV"
    fi

    if [ ! -x "$GESTOS_VENV/bin/python" ]; then
    info "Creando el entorno de gestos (venv con MediaPipe) ..."
    if python3 -m venv --system-site-packages "$GESTOS_VENV" 2>/dev/null; then
      # `--upgrade` en pip primero: las ruedas de MediaPipe usan etiquetas de plataforma
      # que un pip viejo no sabe leer y rechaza con "no matching distribution", que suena
      # a "no existe para tu sistema" cuando el problema es el propio pip.
      if ! "$GESTOS_VENV/bin/pip" install --quiet --no-cache-dir --upgrade pip >/dev/null 2>&1; then
        warn "No se pudo actualizar pip; el modo gestos no se instalará en esta ejecución."
        rm -rf "$GESTOS_VENV"
      elif ! "$GESTOS_VENV/bin/pip" install --quiet --no-cache-dir mediapipe; then
        warn "No se pudo instalar MediaPipe. El modo gestos (SUPER+SHIFT+G) no funcionará; vuelve a intentarlo con: bash ~/GiGiShell/install.sh"
        rm -rf "$GESTOS_VENV"
      fi
    else
      warn "No pude crear el venv de gestos (¿falta python-virtualenv?). El modo gestos no funcionará."
    fi
    else
    info "El entorno de gestos ya existe."
    fi

    # El modelo, aparte del venv: son dos fallos independientes y arreglar uno no debe
    # obligar a rehacer el otro (bajar 200 MB de MediaPipe otra vez por un .task que se
    # truncó sería absurdo).
    if [ ! -s "$GESTOS_MODELO" ]; then
    info "Descargando el modelo de manos (7,8 MB) ..."
    # A un temporal y solo entonces al sitio: una descarga cortada dejaría un .task
    # truncado que MediaPipe rechaza al arrancar con un error de FlatBuffer que no dice
    # nada, y el usuario no tendría forma de saber que hay que volver a bajarlo.
    if curl -fsSL --retry 3 -o "$GESTOS_MODELO.parcial" "$GESTOS_URL"; then
      mv -f "$GESTOS_MODELO.parcial" "$GESTOS_MODELO"
    else
      rm -f "$GESTOS_MODELO.parcial"
      warn "No se pudo descargar el modelo de manos. El modo gestos (SUPER+SHIFT+G) no funcionará; vuelve a intentarlo con: bash ~/GiGiShell/install.sh"
    fi
    else
    info "El modelo de manos ya está descargado."
    fi

    # Comprobación de verdad: que el intérprete del venv pueda IMPORTAR lo que hace falta.
    # Que pip dijera "ok" no basta — una rueda instalada para otra versión de Python instala
    # sin quejarse y revienta al importar, que es justo el modo de fallo que este paso
    # existe para descartar.
    if [ -x "$GESTOS_VENV/bin/python" ] && [ -s "$GESTOS_MODELO" ]; then
    if "$GESTOS_VENV/bin/python" -c 'import mediapipe, cv2' >/dev/null 2>&1; then
      GESTOS_ESTADO="listo"
      info "Modo gestos listo: SUPER+SHIFT+G lo enciende y lo apaga."
    else
      warn "El entorno de gestos se instaló pero no importa (mediapipe/cv2). El modo no funcionará."
    fi
    fi

  # --- Procesos en Rust ---
    #
    # Rust y el enlazador ya están garantizados (asegurar_rust), salvo al actualizar un equipo que
    # borró Rust: ahí los repone compilar_rust, en un subshell para que su `die` no corte aquí. Cada `instalar.sh` corre
    # `cargo test` y solo instala si pasan (o se los salta: EJECUTAR_TESTS). Ninguno tiene ya respaldo en bash ni en
    # TypeScript: uno que no compile deja su función sin hacer, y sale en el resumen final.
    # Al actualizar se saltan los que ya están al día (bin/rust-al-dia.sh).
    rust_al_dia() { (( ACTUALIZAR )) && bash "$GIGISHELL/bin/rust-al-dia.sh" "$1"; }
    RUST_INSTALADOS=()
    RUST_FALLO=0
    compilar_rust() {
      if (asegurar_rust) && bash "$GIGISHELL/$1/instalar.sh"; then
        RUST_INSTALADOS+=("$1")
      else
        RUST_FALLO=1
        return 1
      fi
    }
    EVENTD_ESTADO="fallido"
    for binario in eventd almacenamiento brillo notif-respaldo vista-escritorio transicion-fondo; do
      if rust_al_dia "$binario"; then
        info "gigishell-$binario está al día."
        [[ "$binario" == eventd ]] && EVENTD_ESTADO="listo"
        continue
      fi
      info "Compilando gigishell-$binario ..."
      if compilar_rust "$binario"; then
        [[ "$binario" == eventd ]] && EVENTD_ESTADO="listo"
        continue
      fi
      case "$binario" in
        eventd)           motivo="el monitor de seguridad no correrá" ;;
        almacenamiento)   motivo="Ajustes > Almacenamiento no podrá analizar ni limpiar" ;;
        brillo)           motivo="sin AGS las teclas de brillo no harán nada" ;;
        notif-respaldo)   motivo="con AGS caído las notificaciones se perderán" ;;
        vista-escritorio) motivo="no habrá miniaturas en vivo de los escritorios" ;;
        transicion-fondo) motivo="no habrá transiciones animadas entre fondos" ;;
      esac
      warn "No se pudo compilar gigishell-$binario: $motivo. Reintento: bash ~/GiGiShell/$binario/instalar.sh"
    done

    GUARDIAN_ESTADO="fallido"
  # --- Protección de archivos (gigishell-guardian) ---
    #
    # Se instala APAGADA: el servicio queda en /etc/systemd/system sin habilitar, y se
    # enciende desde Ajustes > Protección de archivos. Apagada no engancha nada en el
    # kernel (coste cero). Rust ya está garantizado; clang y bpftool no se instalan por su
    # cuenta: si faltan, lo dice y sigue. Necesita BPF LSM ('bpf' en
    # /sys/kernel/security/lsm); sin él no se puede usar en este kernel.
    if ! grep -qw bpf /sys/kernel/security/lsm 2>/dev/null; then
    GUARDIAN_ESTADO="sin-bpf"
    warn "El kernel no tiene BPF LSM activo: la protección de archivos no se puede usar en este equipo."
    elif ! command -v clang >/dev/null 2>&1 || ! command -v bpftool >/dev/null 2>&1; then
    GUARDIAN_ESTADO="sin-herramientas"
    warn "Faltan clang o bpftool: no se compila la protección de archivos (${AYUDANTE_AUR:-yay} -S --needed clang bpf y vuelve a ejecutar bash ~/GiGiShell/install.sh)."
    elif rust_al_dia guardian; then
    GUARDIAN_ESTADO="listo"
    info "gigishell-guardian está al día."
    else
    info "Compilando gigishell-guardian ..."
    sudo_prime
    if compilar_rust guardian; then
      GUARDIAN_ESTADO="listo"
    else
      warn "No se pudo instalar gigishell-guardian. Reintento: bash ~/GiGiShell/guardian/instalar.sh"
    fi
    fi

  # --- Borrar Rust, si se eligió ---
    # Con algún binario sin compilar se conserva: los reintentos que se avisan necesitan cargo.
    if (( BORRAR_RUST )) && [[ -x "$HOME/.cargo/bin/rustup" ]]; then
    if (( RUST_FALLO )); then
      warn "Rust se conserva porque algún binario no se compiló. Cuando se arregle, bórralo con: ~/.cargo/bin/rustup self uninstall"
    else
      info "Borrando Rust y cargo ..."
      "$HOME/.cargo/bin/rustup" self uninstall -y </dev/null \
        || warn "No se pudo borrar Rust. Hazlo a mano con: ~/.cargo/bin/rustup self uninstall"
    fi
    fi

  # --- 4. Aplicar el perfil ligero de Dolphin ---
    DOLPHIN_CONFIGURATOR="$GIGISHELL/bin/configurar-dolphin.sh"
    # No es fatal: el perfil de Dolphin son miniaturas y comportamiento del gestor de
    # archivos. Necesita kwriteconfig6, así que con --sin-paquetes o con kconfig sin
    # instalar fallaba y se llevaba por delante la instalación entera por un ajuste estético.
    if [ -x "$DOLPHIN_CONFIGURATOR" ]; then
    info "Configurando miniaturas y comportamiento de Dolphin ..."
    "$DOLPHIN_CONFIGURATOR" aplicar \
      || warn "No se pudo aplicar el perfil de Dolphin (¿falta kconfig?). Vuelve a intentarlo con: $DOLPHIN_CONFIGURATOR aplicar"
    else
    warn "No encontré $DOLPHIN_CONFIGURATOR; Dolphin se queda con sus ajustes de fábrica."
    fi

  # --- 5. Seleccionar el perfil de rendimiento de Kitty ---
    KITTY_SELECTOR="$GIGISHELL/bin/kitty-profile.sh"
    if [[ "$KITTY_PROFILE" == conservar ]]; then
    info "Se conserva el perfil actual de Kitty."
    elif [ -x "$KITTY_SELECTOR" ]; then
    info "Seleccionando el perfil de Kitty ($KITTY_PROFILE) ..."
    "$KITTY_SELECTOR" "$KITTY_PROFILE" \
      || warn "No se pudo activar el perfil de Kitty '$KITTY_PROFILE'. Vuelve a intentarlo con: $KITTY_SELECTOR $KITTY_PROFILE"
    else
    warn "No encontré $KITTY_SELECTOR; Kitty arrancará sin perfil de rendimiento."
    fi

  # --- 6. Seleccionar y aplicar el perfil de rendimiento de Firefox ---
    FIREFOX_SELECTOR="$GIGISHELL/bin/firefox-profile.sh"
    # Al actualizar, la elección sigue siendo la misma aunque cambien los fragmentos
    # o Firefox haya registrado un directorio de perfil predeterminado distinto.
    if [[ "$FIREFOX_PROFILE" == conservar && -x "$FIREFOX_SELECTOR" ]] \
      && (( ! FIREFOX_PROFILE_EXPLICITO && (ACTUALIZAR || ! INTERACTIVE) )) \
      && ! "$FIREFOX_SELECTOR" status >/dev/null 2>&1; then
      firefox_config_dir="${FIREFOX_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/firefox}"
      FIREFOX_PROFILE="$(perfil_actual "$firefox_config_dir/active-profile.js" || printf 'conservar\n')"
    fi
    if [[ "$FIREFOX_PROFILE" == conservar ]]; then
    info "Se conserva el perfil actual de Firefox."
    elif [ -x "$FIREFOX_SELECTOR" ]; then
    info "Seleccionando el perfil de Firefox ($FIREFOX_PROFILE) ..."
    "$FIREFOX_SELECTOR" "$FIREFOX_PROFILE" \
      || warn "No se pudo activar el perfil de Firefox '$FIREFOX_PROFILE'. Vuelve a intentarlo con: $FIREFOX_SELECTOR $FIREFOX_PROFILE"
    else
    warn "No encontré $FIREFOX_SELECTOR; Firefox arrancará sin perfil de rendimiento."
    fi

  # --- 6b. Fijar el almacén de secretos de VS Code ---
    # La sesión no ofrece `org.freedesktop.secrets`, así que VS Code pediría el llavero
    # en cada arranque. El porqué del ajuste, en la cabecera del script.
    if command -v code >/dev/null 2>&1; then
      VSCODE_CONFIGURATOR="$GIGISHELL/bin/configurar-vscode.sh"
      if [ -x "$VSCODE_CONFIGURATOR" ]; then
        info "Fijando el almacén de secretos de VS Code ..."
        "$VSCODE_CONFIGURATOR" aplicar \
          || warn "No se pudo configurar password-store en ~/.vscode/argv.json. Vuelve a intentarlo con: $VSCODE_CONFIGURATOR aplicar"
      else
        warn "No encontré $VSCODE_CONFIGURATOR; VS Code pedirá el llavero del sistema en cada arranque."
      fi
    fi

  # --- 7. Generar el CSS que carga app.ts ---
    SCSS="$GIGISHELL/ags/estilos/style.scss"
    CSS="${XDG_CACHE_HOME:-$HOME/.cache}/gigishell/out.css"
    APP_ICONS="$GIGISHELL/ags/config/app_icons.json"

    [[ -f "$SCSS" ]] || die "Falta $SCSS. La copia de GiGiShell está incompleta; vuelve a ejecutar el instalador o comprueba la rama '$BRANCH'."
    if [[ ! -s "$APP_ICONS" ]]; then
    warn "Falta $APP_ICONS o está vacío; los workspaces usarán iconos gráficos."
    elif command -v jq >/dev/null 2>&1; then
    jq -e 'type == "object" and length > 0 and all(to_entries[]; (.key | type == "string") and (.value | type == "string"))' \
      "$APP_ICONS" >/dev/null \
      || warn "$APP_ICONS no contiene un mapa válido; los workspaces usarán iconos gráficos."
    fi
    # out.css es una caché fuera del repo (~/.cache/gigishell/): la genera
    # ags/scripts/compilar-css.sh (el mismo que corre antes de cada `ags run`). Sin sass solo es fatal si no hay ninguno previo.
    info "Compilando el CSS de AGS ..."
    css_opciones=(--forzar)
    # Sin --forzar, el script solo compila si algún .scss es más nuevo que out.css.
    if (( ACTUALIZAR )); then css_opciones=(); fi
    if ! "$GIGISHELL/ags/scripts/compilar-css.sh" "${css_opciones[@]}"; then
    [[ -s "$CSS" ]] || die "No se pudo generar $CSS (¿falta dart-sass o hay un error de Sass?)."
    warn "No se pudo recompilar el CSS; conservo el out.css anterior."
    fi

  # --- 8. Reconstruir las bases MIME y de aplicaciones de KDE/Dolphin ---
    if command -v update-mime-database >/dev/null; then
    info "Reconstruyendo la base MIME del usuario ..."
    # Sin `|| warn` esto abortaba el instalador con `set -e` cuando la base MIME del
    # usuario tenía un XML inválido: un tipo MIME roto tumbaba una instalación entera.
    update-mime-database "${XDG_DATA_HOME:-$HOME/.local/share}/mime" \
      || warn "Falló update-mime-database; los tipos MIME propios pueden no reconocerse."
    else
    warn "No encontré update-mime-database; los tipos MIME propios no estarán disponibles."
    fi

    if command -v kbuildsycoca6 >/dev/null; then
    info "Reconstruyendo la caché de aplicaciones de KDE 6 ..."
    kbuildsycoca6 --noincremental \
      || warn "Falló kbuildsycoca6; el menú 'Abrir con...' puede quedar incompleto."
    elif command -v kbuildsycoca5 >/dev/null; then
    info "Reconstruyendo la caché de aplicaciones de KDE 5 ..."
    kbuildsycoca5 --noincremental \
      || warn "Falló kbuildsycoca5; el menú 'Abrir con...' puede quedar incompleto."
    else
    warn "No encontré kbuildsycoca6 ni kbuildsycoca5; el menú 'Abrir con...' podría quedar vacío."
    fi



  # --- 10. Perfil de GPU de esta máquina ---
  # La detección también se usa antes de instalar paquetes de vídeo.
  if [[ -s "$GPU_PERFIL" ]]; then
    info "Perfil de GPU ya elegido ($(tr -d '[:space:]' < "$GPU_PERFIL")); no lo toco."
  elif perfil_gpu="$(detectar_perfil_gpu)"; then
    if mkdir -p "$(dirname "$GPU_PERFIL")" && printf '%s\n' "$perfil_gpu" > "$GPU_PERFIL"; then
      info "Perfil de GPU detectado y escrito en $GPU_PERFIL: $perfil_gpu"
    else
      warn "No pude escribir $GPU_PERFIL. Elige el perfil a mano (ver docs/SETUP.md)."
    fi
  else
    warn "No pude identificar la GPU de esta máquina. Elige el perfil en $GPU_PERFIL (ver docs/SETUP.md)."
  fi

  # --- 10. Mitad hyprcursor del tema de puntero ---
    # El compositor dibuja su cursor con hyprcursor; XWayland y los toolkits siguen
    # con XCursor. Un tema de paquete solo trae la mitad XCursor, y libhyprcursor
    # ante un nombre que no encuentra no falla: coge el primer tema con manifest.hl
    # que haya, por orden de lectura del directorio. Sin esto, el tema que elija el
    # usuario en Ajustes no tendría mitad hyprcursor y el compositor acabaría
    # dibujando OTRO tema. Esto le añade esa mitad a $CURSOR_THEME, dejando un único
    # nombre válido para las dos variables.
    #
    # NO se elige el tema aquí: eso es `temaCursor` en ~/.config/gigishell/devices.json,
    # que escribe el usuario desde Ajustes > Dispositivos > Puntero. Generar el tema
    # es preparar el terreno; cambiarle el puntero a alguien que no lo ha pedido, no.
    CURSOR_GEN="$GIGISHELL/bin/generar-hyprcursor.sh"
    CURSOR_AVISO_HECHO=0
    CURSOR_THEME="${CURSOR_THEME:-Bibata-Modern-Ice}"
    if [ -x "$CURSOR_GEN" ]; then
    # El tema por defecto viene de un paquete que puede no estar (ver el gate de
    # bibata-cursor-theme en el paso de paquetes: otra distro, sin chaotic-aur y sin
    # ayudante de AUR). Antes eso terminaba en "no pude generar el tema hyprcursor
    # 'Bibata-Modern-Ice'", un aviso que mandaba a elegir otro tema cuando el problema
    # era un paquete ausente. Si NADIE pidió ese tema explícitamente, se cae a uno que
    # sí esté instalado en vez de fallar: generar la mitad hyprcursor de otro tema no
    # le cambia el puntero a nadie —eso lo decide `temaCursor` en devices.json— así que
    # el peor caso de equivocarse es un directorio de más.
    if ! "$CURSOR_GEN" --ruta "$CURSOR_THEME" >/dev/null 2>&1; then
      if ((CURSOR_THEME_EXPLICITO)); then
        # Aviso ya dado y concreto: el `else` de más abajo no debe añadir encima un
        # "no hay ningún tema instalado" que además sería falso (los hay; el que falta
        # es el pedido).
        warn "El tema de puntero '$CURSOR_THEME' no está instalado; mira los disponibles con '$CURSOR_GEN --list'."
        CURSOR_THEME=""
        CURSOR_AVISO_HECHO=1
      else
        # Preferencias en orden, y como último recurso el primero que liste el propio
        # script: así una distro con otros nombres de tema tampoco se queda sin nada.
        CURSOR_ALTERNATIVA=""
        for CURSOR_CANDIDATO in breeze_cursors Adwaita \
          "$("$CURSOR_GEN" --list 2>/dev/null | awk 'NR>1 { print $1; exit }')"; do
          [ -n "$CURSOR_CANDIDATO" ] || continue
          "$CURSOR_GEN" --ruta "$CURSOR_CANDIDATO" >/dev/null 2>&1 || continue
          CURSOR_ALTERNATIVA="$CURSOR_CANDIDATO"
          break
        done
        if [ -n "$CURSOR_ALTERNATIVA" ]; then
          info "'$CURSOR_THEME' no está instalado; preparo '$CURSOR_ALTERNATIVA' en su lugar."
          CURSOR_THEME="$CURSOR_ALTERNATIVA"
        else
          CURSOR_THEME=""
        fi
      fi
    fi

    if [ -n "$CURSOR_THEME" ]; then
      info "Preparando el tema de puntero '$CURSOR_THEME' para hyprcursor ..."
      # No es fatal: sin esto el escritorio arranca igual, solo que con el puntero
      # de XCursor. Un tema que no esté instalado (otra distro, otro nombre) no debe
      # tumbar una instalación por lo demás correcta. El stderr del generador se mete
      # EN el aviso: antes se lo llevaba el scroll de la instalación y el resumen final
      # decía que algo falló sin decir por qué.
      ERROR_CURSOR="$("$CURSOR_GEN" "$CURSOR_THEME" 2>&1 >/dev/null)" \
        || warn "No se pudo generar el tema hyprcursor '$CURSOR_THEME': ${ERROR_CURSOR:-error del generador}. Elige otro con '$CURSOR_GEN --list' y vuelve a ejecutar el instalador."
    elif ((CURSOR_AVISO_HECHO == 0)); then
      warn "No hay ningún tema de puntero instalado al que añadirle la mitad hyprcursor; el compositor usará XCursor."
    fi
    fi

  # --- 11. Verificación y notas finales ---
  if (( ! ACTUALIZAR )); then configure_default_shell; fi

# La validación ya no aborta con `die`. Morir aquí imprimía "la instalación no está
# completa" y CORTABA antes de las notas finales, que es justo donde se explica qué hacer
# a continuación; y con `set -e` ni siquiera se veía el resumen de lo que sí se hizo. Se
# anota el resultado, se imprime todo, y el código de salida lo decide el resumen final.
# Recoger aquí lo que se lanzó en segundo plano, y no antes: es el último punto donde
# todavía se puede avisar de que algo no bajó, y para entonces ya se han solapado con
# todo lo demás. Va delante de la validación porque el preflight comprueba `pkgfile`.
esperar_descargas_de_fondo
if (( ! DESARROLLO )); then limpiar_temporales; fi

preflight_fallo=0
if [ -x "$GIGISHELL/bin/preflight.sh" ]; then
  info "Validando la instalación ..."
  HOME="$HOME" GIGISHELL="$GIGISHELL" "$GIGISHELL/bin/preflight.sh" --installed \
    || preflight_fallo=1
else
  warn "No se encontró bin/preflight.sh; no puedo validar la instalación."
  preflight_fallo=1
fi
# Los de los binarios Rust ya se han pasado al compilarlos.
if (( DESARROLLO && EJECUTAR_TESTS )) && [[ -f "$GIGISHELL/tests/ejecutar.sh" ]]; then
  info "Ejecutando los tests ..."
  # Con la instalación validada, las pruebas aisladas de escritorio pueden solaparse.
  # Si falla preflight, se pasan en serie para facilitar el diagnóstico.
  args_tests=()
  if (( ! preflight_fallo )); then args_tests+=(--jaulas-en-paralelo); fi
  bash "$GIGISHELL/tests/ejecutar.sh" "${args_tests[@]}" \
    || warn "Algún test falló; el detalle está más arriba. Repítelos con: ~/GiGiShell/tests/ejecutar.sh"
fi
echo
if ((preflight_fallo)); then
  warn "La validación encontró errores; consulta el detalle anterior."
fi
# El resumen final informa del resultado de validación y del modo de instalación.
if ((preflight_fallo)); then
  info "Instalación finalizada con errores de validación."
elif (( ACTUALIZAR )); then
  info "Actualización completa."
elif [[ "$MODO_INSTALACION" == sin-paquetes ]]; then
  info "Instalación completa sin gestionar paquetes."
else
  info "Instalación base completa."
fi
echo "  • Rama:     $BRANCH"
if [[ -d "$BACKUP" ]] && [[ -n "$(find "$BACKUP" -mindepth 1 -print -quit 2>/dev/null)" ]]; then
  echo "  • Copias de seguridad: $BACKUP"
fi
# Al actualizar basta con lo que ha cambiado: el resto de notas son para una instalación nueva.
if (( ACTUALIZAR )); then
  if (( ${#RUST_INSTALADOS[@]} )); then
    echo "  • Binarios recompilados: ${RUST_INSTALADOS[*]}"
  else
    echo "  • Binarios: ya estaban al día."
  fi
  echo "  • Sesión:   cierra la sesión y vuelve a entrar para aplicar los cambios."
else
cat <<'EOF'
  • Secretos: ~/.config/gigishell/spotify-creds.json y ~/.config/gigishell/google-calendar-creds.json
              NO están en el repositorio (excluidos de Git). Restaura tus copias o ejecuta
              ~/GiGiShell/ags/scripts/spotify-auth.sh y ~/GiGiShell/ags/scripts/google-calendar-auth.sh
              La clave de VirusTotal (opcional) se pone en Ajustes > Seguridad > Antivirus.
EOF
if command -v zsh >/dev/null 2>&1 \
  && shell_de_login_es "$(id -un)" "$(command -v zsh)"; then
  cat <<'EOF'
  • Shell:    Zsh es el shell predeterminado.
EOF
fi
if [[ "$KITTY_PROFILE" == conservar ]]; then
  printf '  • Kitty:    se conserva el perfil que ya estaba activo.\n'
else
  printf '  • Kitty:    perfil seleccionado: %s. Cámbialo con ~/GiGiShell/bin/kitty-profile.sh <perfil>.\n' "$KITTY_PROFILE"
fi
if [[ "$FIREFOX_PROFILE" == conservar ]]; then
  printf '  • Firefox:  se conserva el perfil que ya estaba activo.\n'
else
  printf '  • Firefox:  perfil seleccionado: %s. Cámbialo con ~/GiGiShell/bin/firefox-profile.sh <perfil> y reinícialo.\n' "$FIREFOX_PROFILE"
fi
if [ -L /etc/systemd/system/display-manager.service ]; then
    gestor_actual="$(basename "$(readlink -f /etc/systemd/system/display-manager.service)")"
    if [[ "$gestor_actual" == sddm.service ]]; then
      printf '  • SDDM:     activado (display-manager.service -> %s)%s.\n' \
        "$gestor_actual" \
        "$( [[ -n "${SDDM_USUARIO:-}" ]] && printf ', inicio automático en Hyprland' || printf ', solicitará contraseña')"
    else
      printf '  • SDDM:     no activado; el gestor actual es %s y se ha conservado.\n' "$gestor_actual"
    fi
  else
    cat <<'EOF'
  • SDDM:     No se activó; el equipo arrancará en una consola. Actívalo con:
              sudo systemctl enable sddm.service
EOF
fi
if (( DESARROLLO )); then
  cat <<'EOF'
  • Repo:     GiGiShell se versiona en el repo bare ~/.local/share/gigishell/repo.git; úsalo con
              el alias 'gigishell' (p. ej. 'gigishell status'), definido en bash, zsh y fish.
  • Cambios:  el remoto está configurado con HTTPS; para subir cambios, cámbialo a SSH:
              gigishell remote set-url origin git@github.com:mglourido/gigi-shell.git
  • Tests:    instalados. Para comprobar que todo funciona: ~/GiGiShell/tests/ejecutar.sh
EOF
fi
if [[ -s "$GPU_PERFIL" ]]; then
  printf '  • GPU:      perfil «%s» en %s (consulta docs/SETUP.md, «Perfil de GPU», para cambiarlo).\n' \
    "$(tr -d '[:space:]' < "$GPU_PERFIL")" "$GPU_PERFIL"
else
  printf '  • GPU:      no se pudo elegir perfil. Escribe uno en %s (consulta docs/SETUP.md).\n' "$GPU_PERFIL"
fi
cat <<'EOF'
  • Puntero:  elige el tema en Ajustes > Dispositivos > Puntero. Sin elegirlo, el
              compositor usa el puntero de XCursor; para añadir soporte hyprcursor
              a otro tema, ~/GiGiShell/bin/generar-hyprcursor.sh --list.
EOF
if [[ "$GESTOS_ESTADO" == listo ]]; then
  cat <<'EOF'
  • Gestos:   SUPER+SHIFT+G activa el modo. Configúralo en Ajustes > Cámara > Gestos.
              Mientras esté activo, la cámara no estará disponible para videollamadas;
              el indicador rojo de la barra lo señala.
EOF
elif [[ "$GESTOS_ESTADO" == fallido ]]; then
  cat <<'EOF'
  • Gestos:   no se pudo completar la instalación del modo gestos por cámara. Revisa los avisos
              anteriores y vuelve a intentarlo con: bash ~/GiGiShell/install.sh
EOF
fi
case "$EVENTD_ESTADO" in
  listo) cat <<'EOF'
  • Seguridad: el monitor corre en Rust (gigishell-eventd). En una sesión ya abierta, vuelve
              a ejecutar ~/.local/bin/gigishell-eventd para que lo use.
EOF
  ;;
  fallido) cat <<'EOF'
  • Seguridad: no se compiló gigishell-eventd; el monitor de seguridad no correrá.
              Reintento: bash ~/GiGiShell/eventd/instalar.sh
EOF
  ;;
esac
case "${GUARDIAN_ESTADO:-}" in
  listo) cat <<'EOF'
  • Protección de archivos: instalada y APAGADA; se enciende en Ajustes > Protección de archivos.
EOF
  ;;
  sin-bpf) cat <<'EOF'
  • Protección de archivos: no disponible, el kernel no tiene BPF LSM activo.
EOF
  ;;
  sin-herramientas|fallido) cat <<'EOF'
  • Protección de archivos: no instalada (revisa los avisos). Reintento:
              bash ~/GiGiShell/guardian/instalar.sh
EOF
  ;;
esac
case "$CLAMAV_ESTADO" in
  descargada|al_dia)
    if [[ "$CLAMAV_ESTADO" == descargada ]]; then
      estado_firmas="descargadas"
    else
      estado_firmas="ya estaban al día"
    fi
    printf '  • Antivirus: firmas %s. Se revisan al iniciar sesión y se actualizan si tienen más de un día. Consulta la fecha o desactiva la actualización automática en Ajustes > Seguridad > Antivirus.\n' "$estado_firmas"
    ;;
  fallida)
    cat <<'EOF'
  • Antivirus: no se pudieron descargar las firmas de ClamAV. El escáner no podrá analizar
              archivos hasta que se actualicen. Puedes volver a intentarlo con:
              sudo /usr/local/bin/gigishell-clamav-update update
EOF
    ;;
  no_disponible)
    cat <<'EOF'
  • Antivirus: no se pudieron descargar las firmas de ClamAV porque falta ClamAV, sudo o el
              actualizador del sistema. Revisa los avisos anteriores y vuelve a ejecutar bash ~/GiGiShell/install.sh.
EOF
    ;;
esac
if [[ "$INSTALL_HIBERNATION" == 1 ]]; then
  if [[ -n "${HIBERNACION_LISTA:-}" ]]; then
    cat <<'EOF'
  • Hibernar: hace falta REINICIAR. resume= entra por la línea de comandos del kernel y la de
              la sesión actual ya está fijada, así que hasta el reinicio 'gigishell-hibernacion
              estado' seguirá diciendo disponible=no y la fila de Ajustes saldrá apagada. Tras
              reiniciar, el tiempo se pone en Ajustes > Pantalla > Suspensión.
EOF
  else
    cat <<'EOF'
  • Hibernar: la preparación NO terminó bien. Sin swapfile persistente y sin resume= el equipo
              no puede hibernar, y la fila de Ajustes se queda apagada con su motivo. Repítelo
              con: sudo bash ~/GiGiShell/system/hibernacion/gigishell-hibernacion-setup.sh
EOF
  fi
fi
cat <<'EOF'
  • Disco:    Ajustes > Almacenamiento muestra el uso y permite liberar espacio. La limpieza
              automática se configura allí y requiere activación explícita.
  • Sistema:  si necesitas sensores, ejecuta 'sudo sensors-detect'.
  • Sesión:   cierra la sesión y vuelve a entrar para aplicar los cambios y actualizar $SHELL;
              después comprueba con 'ags run "${XDG_CONFIG_HOME:-$HOME/.config}/ags/app.ts"'.
EOF
fi

resumen_degradado

# Código de salida: 1 solo si la validación falló. Los avisos por sí solos no son un
# fallo (falta un paquete opcional, no se pudo cambiar el shell), y devolver error por
# ellos haría que un `install.sh && algo` encadenado dejara de funcionar sin motivo.
if ((preflight_fallo)); then
  echo
  printf '\033[1;31mxx\033[0m %s\n' "Revisa los errores de la validación y repite el instalador cuando los hayas resuelto." >&2
  exit 1
fi
exit 0
