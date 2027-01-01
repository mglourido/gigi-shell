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
# shellcheck source=config-xdg.sh
source "$GIGISHELL/bin/config-xdg.sh"
config_usuario="$(xdg_config_usuario)"
datos_usuario="$(xdg_datos_usuario)"
LINK_BACKUP_EXPLICITO=0
[[ -n "${LINK_BACKUP:-}" ]] && LINK_BACKUP_EXPLICITO=1
LINK_BACKUP_BASE="${LINK_BACKUP:-$HOME/.gigishell-backup-$(date +%Y%m%d-%H%M%S)}"
LINK_BACKUP="$LINK_BACKUP_BASE"
LINK_BACKUP_RESERVADO=0
LINK_BACKUP_USADO=0

# "ruta_relativa_en_GiGiShell::ruta_canonica_absoluta"
LINKS=(
  "ags::$config_usuario/ags"
  "hypr::$config_usuario/hypr"
  "inicializador::$config_usuario/inicializador"
  "rofi/config.rasi::$config_usuario/rofi/config.rasi"
  "rofi/emoji-grid.rasi::$config_usuario/rofi/emoji-grid.rasi"
  # mimeapps.list y kdeglobals NO van aquí: son bases en /etc/xdg (sección "Bases de
  # escritorio", más abajo).
  "menus/applications.menu::$config_usuario/menus/applications.menu"
  "qt6ct/qt6ct.conf::$config_usuario/qt6ct/qt6ct.conf"
  "hyprpolkitagent/hyprpolkitagent.conf::$config_usuario/hyprpolkitagent/hyprpolkitagent.conf"
  "mime/packages/text-x-xresources.xml::$datos_usuario/mime/packages/text-x-xresources.xml"
  "mime/packages/text-x-codigo.xml::$datos_usuario/mime/packages/text-x-codigo.xml"
)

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
  phys="$(readlink -m -- "$(dirname "$1")" 2>/dev/null || true)"
  [[ -n "$phys" && ( "$phys" == "$gigishell_phys" || "$phys" == "$gigishell_phys"/* ) ]]
}

status=0
for entry in "${LINKS[@]}"; do
  src="$GIGISHELL/${entry%%::*}"
  dst="${entry##*::}"

  if [[ -L "$src" ]]; then
    echo "ERROR $src debe ser un archivo o directorio real del repo."
    status=1; continue
  fi

  # El enlace debe quedar fuera del repositorio para proteger su origen.
  if dst_lands_in_repo "$dst"; then
    echo "ABORTO $dst resuelve dentro de $GIGISHELL; no lo enlazo (destruiría el origen)."
    status=1; continue
  fi

  if [[ ! -e "$src" ]]; then
    echo "FALTA origen: $src (esperado para $dst)"
    status=1; continue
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

# Los datos que escribe la sesión viven en los directorios XDG activos.
for dir in "$config_usuario/gigishell" "$config_usuario/power-save" "$datos_usuario/orion"; do
  ruta="$(readlink -m -- "$dir")"
  if [[ "$ruta" == "$gigishell_phys" || "$ruta" == "$gigishell_phys"/* ]]; then
    echo "ABORTO $dir resuelve dentro de $GIGISHELL; los datos deben quedar fuera del repositorio."
    status=1
  elif [[ -d "$dir" ]]; then
    echo "OK    $dir"
  elif [[ -e "$dir" || -L "$dir" || "$mode" == check ]]; then
    echo "FALTA un directorio para datos: $dir"
    status=1
  else
    mkdir -p -- "$dir"
  fi
done

# ── Bases de escritorio ──────────────────────────────────────────────────────
# GIO y KDE combinan la configuración del usuario con las bases globales. La
# instalación usa un directorio global XDG administrado por root. Cuando la
# sesión ya encuentra una base, se conserva su configuración.
bases_diferidas="${LINK_BASES_DIFERIDAS:-0}"
BASES_XDG=(kdeglobals mimeapps.list)
for nombre in "${BASES_XDG[@]}"; do
  base="$GIGISHELL/$nombre"
  instalada="$(xdg_buscar_config_global "$nombre" || true)"
  if [[ -z "$instalada" ]]; then
    if xdg_usa_base_predeterminada; then
      destino="$XDG_BASE_PREDETERMINADA/$nombre"
      if [[ "$bases_diferidas" == 1 ]]; then
        echo "PENDIENTE $destino (lo instala el paso de ficheros de sistema)"
        continue
      fi
      echo "AVISO falta $destino. Instálala con:"
      printf '      sudo install -Dm644 %q %q && %q\n' "$base" "$destino" "$GIGISHELL/bin/link.sh"
      status=1
      continue
    elif [[ ! -r "$config_usuario/$nombre" ]]; then
      echo "AVISO no hay $nombre en los directorios XDG de esta sesión"
    fi
  elif [[ "$instalada" -ef "$XDG_BASE_PREDETERMINADA/$nombre" ]] && ! cmp -s "$base" "$instalada"; then
    echo "AVISO $instalada difiere de $base; se conserva la configuración existente"
  else
    echo "OK    $instalada"
  fi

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
