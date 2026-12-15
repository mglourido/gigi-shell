"""
formatos_fondo.py — qué ficheros son fondos y dónde se buscan. Una sola fuente.

Las extensiones salen de `formatos-fondo.json` (al lado), que leen también AGS
(`ags/modulos/orion/data/wallpaperConfig.ts`) y `wallpaper.sh`: con una lista en
cada lenguaje acabarían discrepando en silencio (un vídeo que Orion enseña y el
sorteo no ve). Los vídeos viven en `<carpeta de vídeos de XDG>/Fondos`, fuera del
repo de imágenes: pesan cientos de MB y se versionan aparte (ver
docs/hyprland-modulos/fondos/README.md).
"""

from __future__ import annotations

import json
import os

_AQUI = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.expanduser("~")

# Si el JSON falta o está roto, las imágenes siguen funcionando como siempre.
_RESPALDO = {"imagen": [".jpg", ".jpeg", ".png", ".webp"], "video": [], "subcarpetaVideos": "Fondos"}


def _cargar() -> dict:
    try:
        with open(os.path.join(_AQUI, "formatos-fondo.json"), encoding="utf-8") as f:
            datos = json.load(f)
        if isinstance(datos, dict):
            return {**_RESPALDO, **datos}
    except (OSError, ValueError):
        pass
    return _RESPALDO


_FORMATOS = _cargar()
EXT_IMAGEN = tuple(e.lower() for e in _FORMATOS["imagen"])
EXT_VIDEO = tuple(e.lower() for e in _FORMATOS["video"])


def es_video(ruta: str) -> bool:
    return ruta.lower().endswith(EXT_VIDEO)


def es_fondo(ruta: str) -> bool:
    return ruta.lower().endswith(EXT_IMAGEN + EXT_VIDEO)


def dir_videos_xdg(user_dirs: str | None = None) -> str:
    """XDG_VIDEOS_DIR de user-dirs.dirs, sin lanzar `xdg-user-dir` (un fork por consulta).
    Sin declarar: ~/Videos, el valor de fábrica de xdg-user-dirs."""
    ruta = user_dirs or os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(HOME, ".config"),
                                     "user-dirs.dirs")
    try:
        with open(ruta, encoding="utf-8") as f:
            for linea in f:
                linea = linea.strip()
                if linea.startswith("XDG_VIDEOS_DIR="):
                    valor = linea.split("=", 1)[1].strip().strip('"')
                    valor = valor.replace("$HOME", HOME)
                    if valor and os.path.isabs(valor):
                        return valor
    except OSError:
        pass
    return os.path.join(HOME, "Videos")


def dir_fondos_video() -> str:
    return os.environ.get("GIGISHELL_WALLPAPER_VIDEO_DIR") or os.path.join(
        dir_videos_xdg(), _FORMATOS["subcarpetaVideos"])


def listar(directorio: str, extensiones: tuple[str, ...]) -> set[str]:
    """Primer nivel nada más: no se baja a subcarpetas (una carpeta de proyecto de Wallpaper
    Engine traería su preview.gif como un fondo más)."""
    try:
        return {os.path.join(directorio, n) for n in os.listdir(directorio)
                if n.lower().endswith(extensiones) and os.path.isfile(os.path.join(directorio, n))}
    except OSError:
        return set()
