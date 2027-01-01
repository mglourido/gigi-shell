#!/usr/bin/env bash
# GiGiShell — ficheros LOCALES de las shells (bash, zsh, fish).
#
# La configuración de las shells está partida en dos:
#
#   compartida, versionada          local de cada equipo, SIN versionar
#   ~/.config/bash/bashrc           ~/.bashrc
#   (sin compartido: fija ZDOTDIR)    ~/.zshenv
#   ~/.config/zsh/gigishell.zshenv     $ZDOTDIR/.zshenv
#   ~/.config/zsh/gigishell.zshrc      $ZDOTDIR/.zshrc
#   ~/.config/fish/conf.d/gigishell.fish  $XDG_CONFIG_HOME/fish/config.fish
#
# El fichero local es el que la shell lee de verdad y el que tocan los
# instaladores (rustup, bun, fnm, opam, el CLI de Antigravity...), que escriben
# siempre en ~/.bashrc, $ZDOTDIR/.zshrc o config.fish y casi siempre con rutas
# absolutas (/home/<usuario>/...). Por eso es el local y no el compartido: si
# esos ficheros se versionaran, cada instalación ensuciaría el repo con rutas
# que otro equipo no tiene; y uno «compilado» a partir de los dos tampoco sirve,
# porque el instalador escribiría en el generado y la siguiente regeneración lo
# borraría. El local empieza cargando el compartido y debajo acumula lo propio
# de la máquina.
#
#   Compartido: alias, funciones, prompt, historial, plugins, ~/.local/bin y todo
#               lo que deba ser igual en cualquier máquina.
#   Local:      PATH y `source` de herramientas instaladas, rutas con el nombre
#               de usuario y cualquier ajuste de un solo equipo.
#
# `bin/preflight.sh --installed` falla si el compartido contiene rutas de ese
# tipo fuera de comentarios (/home/, .cargo/, .bun, opam-init, fnm env, depot_tools).
# ~/.config/zsh/functions/*.zsh sigue versionado tal cual.
#
# ~/.zshenv (el que fija ZDOTDIR) tampoco se versiona, para no dejar ficheros en
# la raíz del repo ni pisar el de quien instala: se crea si falta, y uno ajeno
# sin ZDOTDIR no se toca sin --force.
#
# Este script crea el fichero local cuando falta. Uno que ya existe y NO carga el
# compartido (el de /etc/skel de una instalación nueva, o el viejo versionado
# entero) no se toca salvo con --force, que lo respalda antes: añadirle la línea
# a ciegas duplicaría toda la configuración si ya la llevaba dentro.
#
# Uso:
#   bin/shell-local.sh            crea los que falten; avisa de los que no cargan el compartido
#   bin/shell-local.sh --check    solo informa (exit 0 si todo OK)
#   bin/shell-local.sh --force    respalda (a $LINK_BACKUP) y reemplaza los que no lo cargan
#
# Lo llama bin/link.sh con su mismo modo, y por tanto install.sh (link.sh --force).
set -euo pipefail

# shellcheck source=config-xdg.sh
source "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/config-xdg.sh"
config="$(xdg_config_usuario)"
zdotdir="$(xdg_zdotdir)"
fishdir="${config%/}/fish"
compartido="$HOME/.config"

LINK_BACKUP="${LINK_BACKUP:-$HOME/.gigishell-backup-$(date +%Y%m%d-%H%M%S)}"

mode=link
case "${1:-}" in
  "")      mode=link ;;
  --check) mode=check ;;
  --force) mode=force ;;
  *) echo "uso: shell-local.sh [--check|--force]" >&2; exit 2 ;;
esac

status=0

# El checkout despliega los compartidos debajo de ~/.config. Solo se enlazan
# los archivos que faltan en la ruta activa, dejando las personalizaciones allí.
enlazar_compartidos() {
  local origen="$1" destino="$2" archivo relativo
  shift 2
  [[ "$origen" == "$destino" || "$origen" -ef "$destino" ]] && return 0
  for archivo in "$@"; do
    [[ -f "$archivo" ]] || continue
    relativo="${archivo#"$origen"/}"
    if [[ -e "$destino/$relativo" || -L "$destino/$relativo" ]]; then
      continue
    fi
    if [[ "$mode" == check ]]; then
      echo "FALTA $destino/$relativo -> $archivo"
      status=1
    else
      mkdir -p -- "$(dirname -- "$destino/$relativo")"
      ln -s -- "$archivo" "$destino/$relativo"
      echo "LINK  $destino/$relativo -> $archivo"
    fi
  done
}

enlazar_compartidos "$compartido/zsh" "$zdotdir" \
  "$compartido/zsh/"{gigishell.zshenv,gigishell.zshrc,.p10k.zsh} \
  "$compartido/zsh/functions/"*.zsh "$compartido/zsh/completions/"*.zsh
enlazar_compartidos "$compartido/fish" "$fishdir" \
  "$compartido/fish/conf.d/gigishell.fish" "$compartido/fish/functions/"*.fish

# Cabecera común de los ficheros locales.
cabecera() {  # $1 = fichero compartido que carga
  cat <<EOF
# LOCAL de este equipo: NO se versiona (lo crea ~/GiGiShell/bin/shell-local.sh).
#
# La configuración compartida está en $1 y se carga
# aquí primero. Debajo va solo lo propio de esta máquina: rutas de herramientas
# instaladas (cargo, bun, fnm, opam...) y lo que añadan sus instaladores, que
# escriben siempre en este fichero.
EOF
}

plantilla_bashrc() {
  printf '#\n# ~/.bashrc\n#\n'
  cabecera "~/.config/bash/bashrc"
  printf '[[ -r "$HOME/.config/bash/bashrc" ]] && . "$HOME/.config/bash/bashrc"\n'
}
plantilla_zshenv_raiz() {
  # Lo único que lee zsh antes de saber dónde está su config: fija ZDOTDIR y delega en él.
  cat <<'EOF'
#!/usr/bin/env zsh

[[ "${XDG_CONFIG_HOME:-}" == /* ]] || export XDG_CONFIG_HOME="$HOME/.config"
export ZDOTDIR="${ZDOTDIR:-${XDG_CONFIG_HOME%/}/zsh}"

_gigi_zshenv="$ZDOTDIR/.zshenv"
if [[ "$_gigi_zshenv" -ef "$HOME/.zshenv" ]]; then
    _gigi_zshenv="$ZDOTDIR/gigishell.zshenv"
fi
if ! source "$_gigi_zshenv"; then
    echo "FATAL Error: Could not source $_gigi_zshenv"
    unset _gigi_zshenv
    return 1
fi
unset _gigi_zshenv
EOF
}
plantilla_zshenv() {
  printf '#!/usr/bin/env zsh\n\n'
  cabecera '$ZDOTDIR/gigishell.zshenv'
  printf 'source "$ZDOTDIR/gigishell.zshenv"\n'
}
plantilla_zshrc() {
  # Tiene que ser lo PRIMERO: el compartido arranca con el prompt instantáneo de
  # Powerlevel10k, que deja de servir si algo se ejecuta antes.
  cabecera '$ZDOTDIR/gigishell.zshrc'
  printf 'source "$ZDOTDIR/gigishell.zshrc"\n'
}
plantilla_fish() {
  # Fish carga conf.d/*.fish por su cuenta antes que config.fish: no hace falta
  # ningún source, el fichero existe solo para que los instaladores lo encuentren.
  cat <<'EOF'
# LOCAL de este equipo: NO se versiona (lo crea ~/GiGiShell/bin/shell-local.sh).
#
# La configuración compartida está en conf.d/gigishell.fish, y Fish
# la carga sola antes que este fichero. Aquí va solo lo propio de esta máquina:
# rutas de herramientas instaladas y lo que añadan sus instaladores, que
# escriben siempre en este fichero.
EOF
}

# "fichero_local::patrón que demuestra que carga el compartido::plantilla"
LOCALES=(
  "$HOME/.bashrc::.config/bash/bashrc::plantilla_bashrc"
  "$HOME/.zshenv::ZDOTDIR::plantilla_zshenv_raiz"
  "$zdotdir/.zshrc::gigishell.zshrc::plantilla_zshrc"
  "$fishdir/config.fish::gigishell.fish::plantilla_fish"
)
if [[ "$zdotdir" != "$HOME" && ! "$zdotdir" -ef "$HOME" ]]; then
  LOCALES+=("$zdotdir/.zshenv::gigishell.zshenv::plantilla_zshenv")
fi

escribir() {  # $1 destino, $2 plantilla — atómico
  local tmp
  mkdir -p "$(dirname "$1")"
  tmp="$(mktemp "$1.XXXXXX")"
  "$2" > "$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$1"
}

crear_local() {
  local dst="$1" patron="$2" plantilla="$3" anterior=""
  case "$plantilla" in
    plantilla_zshenv|plantilla_zshrc) anterior="$compartido/zsh/${dst##*/}" ;;
    plantilla_fish) anterior="$compartido/fish/config.fish" ;;
  esac

  if [[ -f "$anterior" && ! -L "$anterior" ]] && carga_compartida "$anterior" "$patron"; then
    mkdir -p -- "$(dirname -- "$dst")"
    cp -pT --no-clobber -- "$anterior" "$dst"
  else
    escribir "$dst" "$plantilla"
  fi
}

carga_compartida() {  # $1 fichero local, $2 ruta compartida esperada
  local dst="$1" patron="$2"
  if [[ "$dst" == "$HOME/.zshenv" ]]; then
    # No carga un compartido: basta con que fije ZDOTDIR, que es lo que lo hace útil.
    grep -qE '^[[:space:]]*(export[[:space:]]+)?ZDOTDIR=' "$dst"
    return
  fi
  if [[ "$dst" == "$fishdir/config.fish" || "$dst" == "$compartido/fish/config.fish" ]]; then
    # Fish carga conf.d automáticamente; config.fish no debe hacer source.
    [[ -r "${dst%/*}/conf.d/gigishell.fish" ]]
    return
  fi

  # Busca la ruta después de una orden `source` o `.` activa. Ignora comentarios
  # y no confunde una mención en texto con una carga real.
  awk -v patron="$patron" '
    /^[[:space:]]*#/ { next }
    {
      linea = $0
      while ((posicion = index(linea, patron)) > 0) {
        prefijo = substr(linea, 1, posicion - 1)
        sub(/^[[:space:]]*/, "", prefijo)
        if (prefijo ~ /^(source|\.)[[:space:]]/ ||
            prefijo ~ /(&&|\|\||;)[[:space:]]*(source|\.)[[:space:]]/) encontrado = 1
        linea = substr(linea, posicion + length(patron))
      }
    }
    END { exit !encontrado }
  ' "$dst"
}

for entrada in "${LOCALES[@]}"; do
  dst="${entrada%%::*}"; resto="${entrada#*::}"
  patron="${resto%%::*}"; plantilla="${resto#*::}"

  if [[ -L "$dst" ]]; then
    echo "WARN  $dst es un symlink; debería ser un fichero local de este equipo"; status=1
  elif [[ ! -e "$dst" ]]; then
    if [[ "$mode" == check ]]; then
      echo "FALTA $dst"; status=1
    else
      crear_local "$dst" "$patron" "$plantilla"; echo "NEW   $dst"
    fi
  elif carga_compartida "$dst" "$patron"; then
    echo "OK    $dst"
  elif [[ "$mode" == force ]]; then
    rel="${dst#"$HOME"/}"
    mkdir -p "$LINK_BACKUP/$(dirname "$rel")"
    mv "$dst" "$LINK_BACKUP/$rel"
    echo "BACKUP $dst -> $LINK_BACKUP/$rel"
    escribir "$dst" "$plantilla"; echo "NEW   $dst"
  else
    echo "WARN  $dst no carga la configuración compartida ($patron)."
    echo "      Pasa lo propio del equipo a mano o usa --force (lo respalda y lo reemplaza)."
    status=1
  fi
done

# Con ZDOTDIR fuera de HOME, Zsh lee los locales de ese directorio.
# Hay instaladores que escriben ahí sin mirar ZDOTDIR (bun lo tiene fijo a
# $HOME/.zshrc): lo que añaden no se aplicaría nunca, sin ningún error. Por eso
# ~/.zshrc es un symlink al local: lo que añadan con `>>` cae donde zsh lee.
# Uno con contenido no se reemplaza sin --force (que lo respalda): puede traer
# otra configuración entera (el de /etc/skel de CachyOS carga la suya) y
# fundirlo a ciegas la duplicaría. Un `sed -i` sobre el symlink lo convierte en
# fichero normal; entonces vuelve a salir el aviso.
if [[ "$zdotdir" == "$HOME" || "$zdotdir" -ef "$HOME" ]]; then
  exit "$status"
fi

zshrc_home="$HOME/.zshrc" zshrc_local="$zdotdir/.zshrc"
if [[ -L "$zshrc_home" && "$(readlink -f "$zshrc_home")" == "$(readlink -f "$zshrc_local")" ]]; then
  echo "OK    $zshrc_home -> $zshrc_local"
elif [[ -e "$zshrc_home" || -L "$zshrc_home" ]] && grep -qvE '^[[:space:]]*(#|$)' "$zshrc_home" 2>/dev/null \
  && [[ "$mode" != force ]]; then
  echo "WARN  $zshrc_home no lo lee zsh (ZDOTDIR=$zdotdir): pasa sus líneas útiles"
  echo "      a $zdotdir/.zshenv (PATH) o .zshrc, o usa --force (lo respalda y lo enlaza)."
  status=1
elif [[ "$mode" == check ]]; then
  echo "FALTA $zshrc_home -> $zshrc_local"; status=1
else
  if [[ -e "$zshrc_home" || -L "$zshrc_home" ]]; then
    mkdir -p "$LINK_BACKUP"
    mv "$zshrc_home" "$LINK_BACKUP/.zshrc"
    echo "BACKUP $zshrc_home -> $LINK_BACKUP/.zshrc"
  fi
  ln -s "$zshrc_local" "$zshrc_home"
  echo "LINK  $zshrc_home -> $zshrc_local"
fi

for huerfano in "$HOME/.zprofile" "$HOME/.zlogin"; do
  [[ -f "$huerfano" ]] || continue
  grep -qvE '^[[:space:]]*(#|$)' "$huerfano" || continue
  echo "WARN  $huerfano no lo lee zsh (ZDOTDIR=$zdotdir): pasa sus líneas útiles"
  echo "      a $zdotdir/.zshenv (PATH) o .zshrc y borra el fichero."
done

exit $status
