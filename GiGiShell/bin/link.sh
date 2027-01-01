#!/usr/bin/env bash
# GiGiShell — instalador/mantenedor de symlinks.
# Enlaza las rutas canónicas XDG a los archivos reales dentro de ~/GiGiShell.
# Idempotente. No pierde datos.
#
# Uso:
#   bin/link.sh            crea/repara symlinks; NO pisa dirs/archivos reales
#   bin/link.sh --check    solo reporta estado (exit 0 si todo OK)
#   bin/link.sh --force    respalda lo que estorbe (a $LINK_BACKUP) y enlaza
#
# Variables:
#   GIGISHELL       raíz (por defecto, el directorio padre de este script)
#   LINK_BACKUP  destino de respaldos en --force (por defecto ~/.gigishell-backup-<fecha>)
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
GIGISHELL="${GIGISHELL:-$(cd -- "$script_dir/.." && pwd)}"
LINK_BACKUP_EXPLICITO=0
[[ -n "${LINK_BACKUP:-}" ]] && LINK_BACKUP_EXPLICITO=1
LINK_BACKUP_BASE="${LINK_BACKUP:-$HOME/.gigishell-backup-$(date +%Y%m%d-%H%M%S)}"
LINK_BACKUP="$LINK_BACKUP_BASE"
LINK_BACKUP_RESERVADO=0
LINK_BACKUP_USADO=0

# "ruta_relativa_en_GiGiShell::ruta_canonica_absoluta"
LINKS=(
  "ags::$HOME/.config/ags"
  "hypr::$HOME/.config/hypr"
  "inicializador::$HOME/.config/inicializador"
  "rofi/config.rasi::$HOME/.config/rofi/config.rasi"
  "rofi/emoji-grid.rasi::$HOME/.config/rofi/emoji-grid.rasi"
  # mimeapps.list y kdeglobals NO van aquí: son bases en /etc/xdg (sección "Bases de
  # escritorio", más abajo).
  "menus/applications.menu::$HOME/.config/menus/applications.menu"
  "qt6ct/qt6ct.conf::$HOME/.config/qt6ct/qt6ct.conf"
  "hyprpolkitagent/hyprpolkitagent.conf::$HOME/.config/hyprpolkitagent/hyprpolkitagent.conf"
  "mime/packages/text-x-xresources.xml::$HOME/.local/share/mime/packages/text-x-xresources.xml"
  "mime/packages/text-x-codigo.xml::$HOME/.local/share/mime/packages/text-x-codigo.xml"
)

# Orígenes que son datos de runtime y arrancan vacíos: se crean si faltan,
# en vez de fallar. Evita tener que versionar un .gitkeep sólo para el symlink.
CREATABLE=()

mode=link
case "${1:-}" in
  "")       mode=link ;;
  --check)  mode=check ;;
  --force)  mode=force ;;
  *) echo "uso: link.sh [--check|--force]" >&2; exit 2 ;;
esac

reservar_backup() {
  (( LINK_BACKUP_RESERVADO )) && return 0
  if (( LINK_BACKUP_EXPLICITO )); then
    mkdir -p -- "$LINK_BACKUP" || return 1
  else
    local candidato="$LINK_BACKUP_BASE" sufijo=0
    while ! mkdir -- "$candidato" 2>/dev/null; do
      [[ -e "$candidato" || -L "$candidato" ]] || return 1
      sufijo=$((sufijo + 1))
      candidato="$LINK_BACKUP_BASE-$sufijo"
    done
    LINK_BACKUP="$candidato"
  fi
  LINK_BACKUP_RESERVADO=1
}

backup() {  # respalda $1 preservando su ruta relativa a $HOME
  local dst="$1" rel="${1#"$HOME"/}" destino
  reservar_backup || { echo "ERROR no pude reservar $LINK_BACKUP" >&2; return 1; }
  destino="$LINK_BACKUP/$rel"
  if [[ -e "$destino" || -L "$destino" ]]; then
    echo "ERROR ya existe una copia de seguridad en $destino; no sobrescribo nada." >&2
    return 1
  fi
  mkdir -p -- "$(dirname "$destino")" || return 1
  mv -- "$dst" "$destino" || return 1
  LINK_BACKUP_USADO=1
  echo "BACKUP $dst -> $destino"
}

gigishell_phys="$(readlink -f "$GIGISHELL")"
GIGISHELL="$gigishell_phys"

# git que versiona GiGiShell: el repo bare ~/.local/share/gigishell/repo.git (lo normal, ver install.sh)
# o, si el árbol fuera un clon corriente, el repo del propio directorio.
GIT=()
if git --git-dir="$HOME/.local/share/gigishell/repo.git" --work-tree="$HOME" rev-parse --git-dir >/dev/null 2>&1; then
  GIT=(git --git-dir="$HOME/.local/share/gigishell/repo.git" --work-tree="$HOME")
elif git -C "$GIGISHELL" rev-parse --show-toplevel >/dev/null 2>&1; then
  GIT=(git -C "$GIGISHELL")
fi

# ¿El destino cae FÍSICAMENTE dentro del repo? Eso sólo pasa si algún ancestro
# suyo es un symlink que apunta a GiGiShell, y es fatal: el kernel resuelve el
# destino a través de ese symlink, así que `ln -sfn` (y peor, el backup() de
# --force) escriben sobre el archivo de ORIGEN.
dst_lands_in_repo() {
  local phys
  phys="$(readlink -f "$(dirname "$1")" 2>/dev/null || true)"
  [[ -n "$phys" && ( "$phys" == "$gigishell_phys" || "$phys" == "$gigishell_phys"/* ) ]]
}

# Symlinks heredados de un mapeo viejo. Cuando una entrada enlazaba un
# directorio entero ("rofi::$HOME/.config/rofi") y después se afinó a un archivo
# suelto ("rofi/config.rasi::$HOME/.config/rofi/config.rasi"), el symlink de
# directorio se quedó en el sistema y convirtió el destino nuevo en una ruta
# dentro del repo: link.sh se comía su propio origen (lo movía al backup y lo
# dejaba como un symlink a sí mismo). Se borran; no se pierde nada, el
# directorio real vive en el repo. Presupone que ninguna entrada de LINKS está
# anidada dentro de otra.
prune_legacy_dirlinks() {
  local dst="$1" src="$2" p phys rel src_rel
  src_rel="${src#"$GIGISHELL"/}"
  p="$(dirname "$dst")"
  while [[ "$p" == "$HOME"/* ]]; do
    # Solo limpiar el antiguo enlace de un subdirectorio que corresponda a un
    # prefijo real del origen de esta entrada. Nunca borrar enlaces generales
    # como ~/.config o ~/.local/share: podrían redirigir otras aplicaciones.
    rel=
    if [[ "$p" == "$HOME/.config/"* ]]; then
      rel="${p#"$HOME/.config/"}"
    elif [[ "$p" == "$HOME/.local/share/"* ]]; then
      rel="${p#"$HOME/.local/share/"}"
    fi
    if [[ -n "$rel" && ( "$src_rel" == "$rel" || "$src_rel" == "$rel/"* ) && -L "$p" ]]; then
      phys="$(readlink -f "$p" 2>/dev/null || true)"
      if [[ "$phys" == "$gigishell_phys/$rel" ]]; then
        if [[ "$mode" == check ]]; then
          echo "HEREDADO $p -> $phys (symlink viejo al repo; $dst caería dentro de GiGiShell)"
          return 1
        fi
        rm -f "$p"
        echo "LIMPIO $p (symlink heredado al repo; impedía enlazar $dst)"
      fi
    fi
    p="$(dirname "$p")"
  done
  return 0
}

# Secuela del bug anterior: el origen quedó machacado por un symlink a sí mismo.
# Los orígenes son siempre archivos/dirs reales, así que un symlink acá es daño,
# no una configuración válida. Se restaura desde git.
repair_clobbered_src() {
  local src="$1"
  [[ -L "$src" ]] || return 0
  if [[ "$mode" == check ]]; then
    echo "DAÑADO $src es un symlink; debería ser un archivo real del repo"; return 1
  fi
  rm -f "$src"
  if (( ${#GIT[@]} )) && "${GIT[@]}" checkout -- "$src" 2>/dev/null && [[ -e "$src" ]]; then
    echo "REPARO $src (restaurado desde git)"
    return 0
  fi
  echo "DAÑADO $src era un symlink corrupto: lo borré, pero no pude restaurarlo desde git."
  echo "      Recuperá el archivo (buscá en $HOME/.gigishell-backup-*/ o, de instalaciones viejas, $HOME/.dotfiles-backup-*/) y repetí."
  return 1
}

status=0
for entry in "${LINKS[@]}"; do
  src="$GIGISHELL/${entry%%::*}"
  dst="${entry##*::}"

  if ! prune_legacy_dirlinks "$dst" "$src" || ! repair_clobbered_src "$src"; then
    status=1; continue
  fi

  # Red de seguridad: si tras la limpieza el destino sigue cayendo dentro del
  # repo, es un mapeo mal puesto en LINKS. Enlazarlo destruiría el origen.
  if dst_lands_in_repo "$dst"; then
    echo "ABORTO $dst resuelve dentro de $GIGISHELL; no lo enlazo (destruiría el origen)."
    status=1; continue
  fi

  if [[ ! -e "$src" ]]; then
    if [[ " ${CREATABLE[*]} " == *" ${entry%%::*} "* ]]; then
      mkdir -p "$src"; echo "MKDIR $src (dato de runtime)"
    else
      echo "FALTA origen: $src (esperado para $dst)"; status=1; continue
    fi
  fi

  # ¿ya es el symlink correcto?
  if [[ -L "$dst" && "$(readlink -f "$dst")" == "$(readlink -f "$src")" ]]; then
    echo "OK    $dst"; continue
  fi

  # existe algo en el destino que no es el symlink correcto
  if [[ -e "$dst" || -L "$dst" ]]; then
    if [[ "$mode" == check ]]; then
      echo "DIFIERE $dst (esperado -> $src)"; status=1; continue
    fi
    if [[ -L "$dst" ]]; then
      # Respaldar también el enlace incorrecto, incluidos los rotos: aunque el
      # destino real siga intacto, el enlace puede contener una ruta útil.
      if [[ "$mode" == force ]] && ! backup "$dst"; then
        status=1; continue
      fi
    elif [[ "$mode" == force ]]; then
      if ! backup "$dst"; then status=1; continue; fi
    else
      echo "AVISO $dst es un archivo o directorio real; usa --force para guardarlo y crear el enlace. No lo modifico."
      status=1; continue
    fi
  fi

  if [[ "$mode" == check ]]; then
    echo "FALTA symlink: $dst -> $src"; status=1; continue
  fi

  mkdir -p "$(dirname "$dst")"
  ln -sfn "$src" "$dst"
  echo "LINK  $dst -> $src"
done

# ── Migración: gigios -> gigishell (renombrado del proyecto, 2026-09-23) ──────
# Las carpetas de datos de usuario se llamaban ~/.config/gigios,
# ~/.local/share/gigios y ~/.cache/gigios. Se mueven una sola vez a su nombre
# nuevo y en la vieja queda un symlink hacia la nueva: una sesión que ya estaba
# corriendo (AGS, monitores de hypr/scripts) sigue escribiendo en la ruta vieja
# hasta que se reinicie, y sin el enlace esos datos acabarían en un directorio
# que ya nadie lee. Si existen las dos como carpetas reales, no se toca nada y
# se avisa: fusionarlas a ciegas podría pisar datos.
for base in "$HOME/.config" "$HOME/.local/share" "$HOME/.cache"; do
  old="$base/gigios"; new="$base/gigishell"
  [[ -e "$old" && ! -L "$old" ]] || continue
  if [[ -e "$new" ]]; then
    echo "AVISO $old y $new existen a la vez; revísalo a mano"; status=1; continue
  fi
  if [[ "$mode" == check ]]; then
    echo "MIGRAR $old -> $new"; status=1; continue
  fi
  if mv "$old" "$new"; then
    if ln -s "gigishell" "$old"; then
      echo "MOVE  $new <- $old (queda symlink de compatibilidad)"
    else
      mv "$new" "$old" 2>/dev/null || true
      echo "ERROR No pude crear el symlink de compatibilidad $old; revisa la migración." >&2
      status=1
    fi
  else
    echo "ERROR No pude mover $old a $new; no se completó la migración." >&2
    status=1
  fi
done

# ── Datos de runtime que ya NO viven dentro del repo ─────────────────────────
# power-save y orion se enlazaban antes con un symlink XDG -> GiGiShell (mismo
# esquema que el resto de LINKS), pero eso deja el dato REAL dentro del árbol
# que gestiona git: un `git clean`, un reset del checkout bare o restaurar un
# backup del repo se lo llevaría por delante. Ahora el dato real vive
# directamente en su ruta XDG, sin symlink de por medio; esto solo migra lo
# que quede de instalaciones con el esquema viejo (symlink apuntando al repo,
# o el propio directorio todavía dentro de GiGiShell) y crea la ruta si falta.
config_usuario="${XDG_CONFIG_HOME:-$HOME/.config}"
datos_usuario="${XDG_DATA_HOME:-$HOME/.local/share}"
MIGRATE_OUT=(
  "cache/power-save::$config_usuario/power-save"
  "state/orion::$datos_usuario/orion"
)
for entry in "${MIGRATE_OUT[@]}"; do
  src="$GIGISHELL/${entry%%::*}"
  dst="${entry##*::}"

  if [[ -L "$dst" ]]; then
    phys="$(readlink -f "$dst" 2>/dev/null || true)"
    if [[ -n "$phys" && ( "$phys" == "$gigishell_phys" || "$phys" == "$gigishell_phys"/* ) ]]; then
      if [[ "$mode" == check ]]; then
        echo "MIGRAR $dst (symlink viejo al repo; debería ser un directorio real)"; status=1; continue
      fi
      rm -f "$dst"
      mkdir -p "$(dirname "$dst")"
      if [[ -e "$src" ]]; then mv "$src" "$dst"; echo "MOVE  $dst <- $src"
      else mkdir -p "$dst"; echo "MKDIR $dst (dato de runtime)"; fi
      rmdir "$(dirname "$src")" 2>/dev/null || true
    fi
  elif [[ ! -e "$dst" && -e "$src" ]]; then
    if [[ "$mode" == check ]]; then
      echo "MIGRAR $dst (datos aún en $src)"; status=1; continue
    fi
    mkdir -p "$(dirname "$dst")"
    mv "$src" "$dst"; echo "MOVE  $dst <- $src"
    rmdir "$(dirname "$src")" 2>/dev/null || true
  elif [[ ! -e "$dst" ]]; then
    if [[ "$mode" == check ]]; then
      echo "FALTA $dst (dato de runtime; se crea vacío)"; status=1; continue
    fi
    mkdir -p "$dst"; echo "MKDIR $dst (dato de runtime)"
  else
    echo "OK    $dst"
  fi
done

# ── Foto de perfil ───────────────────────────────────────────────────────────
# Copia única en el data dir XDG (~/.local/share/gigishell/face.png); la leen AGS
# (modulos/ajustes/cuenta/avatar.ts) y hyprlock. Fuera del repo y sin versionar, porque es
# personal — pero tampoco en ~/.cache: se elige desde Ajustes > Cuenta y no se
# regenera desde ningún master, así que un limpiador de cache la borraría para
# siempre. Aquí solo se migra la ubicación vieja; ponerla es cosa de Ajustes.
face_dst="$HOME/.local/share/gigishell/face.png"
face_old="$HOME/.cache/gigios/face.png"
if [[ -e "$face_dst" ]]; then
  echo "OK    $face_dst"
elif [[ ! -e "$face_old" ]]; then
  echo "OPCIONAL $face_dst no existe; AGS mostrará iniciales y hyprlock omitirá el avatar"
elif [[ "$mode" == check ]]; then
  echo "MIGRAR $face_old -> $face_dst"; status=1
else
  mkdir -p "$(dirname "$face_dst")"
  mv -f "$face_old" "$face_dst"
  echo "MOVE  $face_dst <- $face_old"
fi

# ── Migración: ajustes de AGS -> ~/.config/gigishell ────────────────────────────
# Antes los JSON de usuario/estado de AGS vivían en ~/.config/ags/config/ (dentro
# del symlink al repo, así que caían versionados). Ahora la UI de AGS escribe en
# ~/.config/gigishell/, una carpeta real fuera del repo. Se mueve una sola vez lo que
# quede en la ruta vieja; no se pisa lo ya migrado.
#
# ags/config/ NO desapareció: sigue siendo la carpeta de datos versionados del
# shell (app_icons.json, tamanos_iconos.json, avisos-sistema.json, acento-parametros.json — los valores
# de fábrica del acento adaptativo, que lee también acento-fondo.py; ajustes-fondo.json — los rangos
# de la ficha de cada fondo, que lee también hypr/scripts/lib/ajustes_fondo.py). Solo migran los JSON de usuario, así que KEEP_IN_REPO
# se queda donde está — sin esta lista la migración se lo llevaba a
# ~/.config/gigishell/ y AGS dejaba de encontrarlo (workspaces sin iconos).
#
# NO se migra aquí ~/.config/ags/calendar-events.json (el almacén viejo del
# calendario, que también caía dentro del repo por el symlink). Lo hace el propio
# AGS al arrancar, en modulos/calendario/persistencia/repositorio.ts: solo él sabe
# convertir el formato antiguo al esquema nuevo, y moverlo a ciegas desde aquí
# dejaría un fichero que el panel no entiende.
old_cfg="$HOME/.config/ags/config"
new_cfg="$config_usuario/gigishell"
# avisos-sistema.json es el catálogo de avisos del sistema (modulos/notificaciones/rules/
# catalogoSistema.ts): migrado, Ajustes > Notificaciones > Sistema saldría vacía y ningún
# aviso tendría sus efectos de fábrica.
KEEP_IN_REPO=(app_icons.json avisos-sistema.json acento-parametros.json ajustes-fondo.json tamanos_iconos.json tipos-amenaza.json)
if [[ "$mode" != check ]]; then
  mkdir -p "$new_cfg"
fi
# Solo si ~/.config/ags es el del repo: sin --force un AGS propio del usuario sigue siendo un
# directorio real, y su config/ no es nuestra.
if [[ -d "$old_cfg" && "$(readlink -f "$HOME/.config/ags")" == "$gigishell_phys/ags" ]]; then
  shopt -s nullglob
  for f in "$old_cfg"/*; do
    name="$(basename "$f")"
    keep=0
    for k in "${KEEP_IN_REPO[@]}"; do
      [[ "$name" == "$k" ]] && keep=1
    done
    if (( keep )); then
      echo "KEEP  $f (dato versionado del repo)"
    elif [[ -e "$new_cfg/$name" ]]; then
      echo "SKIP  $new_cfg/$name (ya migrado)"
    elif [[ "$mode" == check ]]; then
      echo "PENDIENTE migrar $f -> $new_cfg/$name"; status=1
    else
      mv "$f" "$new_cfg/$name"
      echo "MOVE  $f -> $new_cfg/$name"
    fi
  done
  shopt -u nullglob
  if [[ "$mode" != check ]]; then
    rmdir "$old_cfg" 2>/dev/null || true
  fi
fi

# Algunos almacenes todavía escribían en las rutas por defecto con XDG personalizado.
# Recupera el dato persistente si el destino está vacío, sin mover el original.
copiar_datos_anteriores() {
  local origen="$1" destino="$2" nombre encontrados=0
  local marca="$destino/.migracion-xdg"
  shift 2
  [[ "$origen" != "$destino" && ! -e "$marca" && ! -L "$marca" ]] || return 0
  for nombre in "$@"; do
    [[ -f "$origen/$nombre" && ! -L "$origen/$nombre" ]] || continue
    encontrados=1
    [[ ! -e "$destino/$nombre" && ! -L "$destino/$nombre" ]] || continue
    if [[ "$mode" == check ]]; then
      echo "PENDIENTE copiar $origen/$nombre -> $destino/$nombre"
      status=1
    else
      cp -pT --no-clobber -- "$origen/$nombre" "$destino/$nombre"
      echo "COPY  $destino/$nombre <- $origen/$nombre"
    fi
  done
  # Una copia histórica de credenciales no debe reaparecer tras desvincular la cuenta.
  if (( encontrados )) && [[ "$mode" != check ]]; then
    ( set -o noclobber; : > "$marca" )
  fi
}

copiar_datos_anteriores "$HOME/.config/gigishell" "$new_cfg" \
  preferences.json apps-predeterminadas.json apps-inicio.json calendario.json reloj.json \
  puntosDulces.json google-calendar-creds.json google-calendar-sync.json antivirus.json \
  security.json virustotal-creds.json
copiar_datos_anteriores "$HOME/.config/power-save" "$config_usuario/power-save" config.json
copiar_datos_anteriores "$HOME/.local/share/orion" "$datos_usuario/orion" favorites.json historial.json

# ── Bases de escritorio: el repo pone los valores, el usuario los pisa en local ──
# mimeapps.list y kdeglobals estaban enlazados a ~/.config, y cualquier app que guardara
# un ajuste (Dolphin > Preferencias, «Abrir con > Recordar», Firefox como navegador
# predeterminado, `xdg-mime default`) escribía a través del symlink DENTRO DEL REPO:
# cambios sin commitear en `gigishell status` que no tocaba subir. Las dos
# especificaciones tienen cascada por XDG_CONFIG_DIRS, así que el fichero del repo se
# instala como BASE en /etc/xdg (copia con sudo, paso de ficheros de sistema de
# install.sh) y ~/.config queda como fichero REAL del usuario, fuera de git, con prioridad
# sobre la base entrada a entrada (medido con `gio mime`, `xdg-mime query default` y
# `kreadconfig6`).
#   • /etc/xdg y no una ruta de $HOME: XDG_CONFIG_DIRS no llega a lo que arranca D-Bus
#     (Dolphin es activable por D-Bus), y ~/.local/share/applications/mimeapps.list —la
#     otra ruta de menor prioridad— la escribe alguna app (apareció creada vacía), así
#     que enlazarla al repo reabriría el mismo agujero.
#   • Efecto secundario buscado: una app KDE que reescribe ~/.config/kdeglobals ya no
#     puede llevarse [UiSettings] ColorScheme=BreezeDark por delante (KColorSchemeManager
#     lo sigue leyendo de la base), que era lo único que hacía reparar-kdeglobals.sh.
#   • Contrapartida: editar la base en el repo no surte efecto hasta reinstalarla. Por eso
#     aquí se compara con `cmp` y se avisa.
# Aquí solo se retiran los symlinks del esquema viejo, y solo cuando la base ya está
# instalada: quitarlos antes dejaría las apps KDE en tema claro y sin asociaciones.
# Nunca se toca un fichero real.
# LINK_BASES_DIFERIDAS=1 lo pasa install.sh en su paso 3: las bases las instala él mismo
# en el paso 4 (hace falta sudo), DESPUÉS de esta pasada. Sin esto, una base ausente
# (máquina nueva) o desfasada (actualización que la cambia) daba status=1 y el instalador
# moría con «No se pudieron crear todos los enlaces» antes de llegar a instalarla — con
# todos los enlaces en OK y sin poder salir nunca de ahí reejecutándolo.
bases_diferidas="${LINK_BASES_DIFERIDAS:-0}"
BASES_XDG=(kdeglobals mimeapps.list)
for nombre in "${BASES_XDG[@]}"; do
  base="$GIGISHELL/$nombre"
  instalada="/etc/xdg/$nombre"
  viejo="$HOME/.config/$nombre"
  if [[ ! -e "$instalada" ]]; then
    if [[ "$bases_diferidas" == 1 ]]; then
      echo "PENDIENTE $instalada (base de $nombre; la instala el paso de ficheros de sistema)"
      continue
    fi
    echo "AVISO falta $instalada (base de $nombre). Instálala con:"
    echo "      sudo install -Dm644 $base $instalada && $GIGISHELL/bin/link.sh"
    status=1; continue
  fi
  if cmp -s "$base" "$instalada"; then
    echo "OK    $instalada"
  elif [[ "$bases_diferidas" == 1 ]]; then
    echo "PENDIENTE $instalada difiere de $base (la reinstala el paso de ficheros de sistema)"
  else
    echo "AVISO $instalada difiere de $base; reinstálala con:"
    echo "      sudo install -Dm644 $base $instalada"
    status=1
  fi
  [[ -L "$viejo" ]] || continue
  # `-m`: también un enlace roto que apuntara al repo es del esquema viejo.
  phys="$(readlink -m "$viejo")"
  [[ "$phys" == "$gigishell_phys" || "$phys" == "$gigishell_phys"/* ]] || continue
  if [[ "$mode" == check ]]; then
    echo "RETIRAR $viejo (symlink viejo al repo; las apps escribirían dentro de GiGiShell)"
    status=1; continue
  fi
  rm -f "$viejo"
  echo "RETIRO $viejo (symlink viejo al repo; ahora es un fichero local del usuario)"
done

# ── Ficheros locales de las shells ──────────────────────────────────────────
# ~/.bashrc, $ZDOTDIR/.zshrc|.zshenv y fish/config.fish no se versionan: son de
# cada equipo y cargan la configuración compartida. Una instalación nueva no los
# trae del checkout, así que se crean aquí. Ver la cabecera de shell-local.sh.
shell_local="$GIGISHELL/bin/shell-local.sh"
if [[ -x "$shell_local" ]]; then
  case "$mode" in
    check) "$shell_local" --check || status=1 ;;
    force) LINK_BACKUP="$LINK_BACKUP" "$shell_local" --force || status=1 ;;
    *)     "$shell_local" || status=1 ;;
  esac
fi

# ── Git hooks: verificaciones antes de cada push ────────────────────────────
# core.hooksPath es configuración local y no viaja en el repo. GIT ya detectó
# arriba tanto el bare ~/.local/share/gigishell/repo.git (worktree $HOME) como un clon convencional;
# reutilizarlo es esencial porque `git -C GiGiShell` no reconoce el bare repo.
if ((${#GIT[@]} > 0)) && [[ -d "$GIGISHELL/.githooks" ]]; then
  hooks_path="$GIGISHELL/.githooks"
  current="$("${GIT[@]}" config --local --get core.hooksPath || true)"
  if [[ "$current" != "$hooks_path" ]]; then
    if [[ "$mode" == check ]]; then
      echo "FALTA  core.hooksPath -> $hooks_path"
      status=1
    else
      "${GIT[@]}" config --local core.hooksPath "$hooks_path"
      echo "HOOK  core.hooksPath -> $hooks_path"
    fi
  fi
fi

# ── Reglas de ignore de $HOME ───────────────────────────────────────────────
# El work-tree del bare ES $HOME: sus reglas (credenciales, binarios, ficheros locales de las
# shells) viven en GiGiShell/gitignore-home y core.excludesFile, que es local, apunta allí. Sin
# esto un `add -A` distraído publicaría ~/.git-credentials.
if ((${#GIT[@]} > 0)) && [[ -f "$GIGISHELL/gitignore-home" ]]; then
  excludes_path="$GIGISHELL/gitignore-home"
  current="$("${GIT[@]}" config --local --get core.excludesFile || true)"
  if [[ "$current" != "$excludes_path" ]]; then
    if [[ "$mode" == check ]]; then
      echo "FALTA  core.excludesFile -> $excludes_path"
      status=1
    else
      "${GIT[@]}" config --local core.excludesFile "$excludes_path"
      echo "IGNORE  core.excludesFile -> $excludes_path"
    fi
  fi
fi

if [[ "$mode" == force && $LINK_BACKUP_USADO -eq 1 ]]; then
  echo "Respaldos en: $LINK_BACKUP"
fi
exit $status
