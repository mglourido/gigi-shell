"""
ajustes_fondo.py — la corrección de imagen y los controles de vídeo de cada fondo (su ficha en Orion).

Los rangos, pasos y valores neutros salen de `ags/config/ajustes-fondo.json`, el mismo que pinta los
deslizadores de la ficha: una sola fuente. Lo que el usuario eligió vive en `wallpapers.json`,
`fondos[ruta].imagen` / `.video`, y aquí se vuelve a acotar (el fichero se puede editar a mano).

UNA TABLA, TRES SALIDAS. Todo se traduce a un grafo de filtros de ffmpeg (`filtro_imagen`), y ese
mismo grafo lo usan ffmpeg para la copia ajustada de una imagen y para los fotogramas de un vídeo, y
mpv (`vf=lavfi=[…]`) para el vídeo en marcha. Así la imagen de llegada de la transición casa con el
primer fotograma de mpvpaper: con dos traducciones (magick para imágenes, ffmpeg para vídeo) el
relevo enseñaría un salto de color.

Pura salvo `de_config`, que solo lee el JSON del usuario.
"""

from __future__ import annotations

import json
import os

_FABRICA_RUTA = os.path.join(os.path.dirname(os.path.realpath(__file__)),
                             "..", "..", "..", "ags", "config", "ajustes-fondo.json")
CONFIG = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config"),
                      "gigishell", "wallpapers.json")


def _cargar_fabrica() -> dict:
    try:
        with open(_FABRICA_RUTA, encoding="utf-8") as f:
            datos = json.load(f)
        if isinstance(datos, dict):
            return datos
    except (OSError, ValueError):
        pass
    return {"imagen": {}, "video": {}}   # sin rangos no hay ajustes: el fondo se ve como siempre


FABRICA = _cargar_fabrica()


def _decimales(paso: float) -> int:
    texto = f"{paso:.6f}".rstrip("0")
    return len(texto.split(".")[1]) if "." in texto else 0


def normalizar(grupo: str, bruto: object) -> dict[str, float]:
    """Solo los valores que se apartan del neutro, acotados a rango y paso. Clave desconocida o
    no numérica: fuera. Vacío = sin ajustes (no se genera nada)."""
    defs = FABRICA.get(grupo, {})
    if not isinstance(bruto, dict):
        return {}
    salida: dict[str, float] = {}
    for clave, d in defs.items():
        v = bruto.get(clave)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
            continue
        v = min(d["max"], max(d["min"], float(v)))
        v = round(d["min"] + round((v - d["min"]) / d["paso"]) * d["paso"], _decimales(d["paso"]))
        if v != d["valor"]:
            salida[clave] = v
    return salida


def de_config(ruta: str) -> tuple[dict[str, float], dict[str, float]]:
    """(imagen, video) de ese fondo en wallpapers.json; vacíos si no hay o no se puede leer."""
    try:
        with open(CONFIG, encoding="utf-8") as f:
            entrada = (json.load(f).get("fondos") or {}).get(ruta) or {}
    except (OSError, ValueError, AttributeError):
        return {}, {}
    if not isinstance(entrada, dict):
        return {}, {}
    return normalizar("imagen", entrada.get("imagen")), normalizar("video", entrada.get("video"))


def _n(v: float) -> str:
    return f"{v:.4f}".rstrip("0").rstrip(".")


def filtro_imagen(aj: dict[str, float]) -> str:
    """Grafo de ffmpeg de la corrección de imagen, sin espacios (va dentro de una opción de mpv), o "".

    Escalas, elegidas para que los extremos del deslizador sean fuertes pero no destruyan la imagen:
      brillo ±100      → eq brightness ±0.4 (de ±1)
      contraste ±100   → eq contrast 0..2 (1 neutro)
      saturación ±100  → eq saturation 0..2 (0 = blanco y negro)
      gamma            → eq gamma tal cual
      tono ±180        → hue, en grados
      temperatura ±100 → colortemperature: + más cálida (6500 K − 25·t, 4000..9000 K; más allá es naranja puro)
      desenfoque 0..30 → gblur sigma, en píxeles del fondo
    """
    partes = []
    eq = []
    if "brillo" in aj:
        eq.append(f"brightness={_n(aj['brillo'] / 100 * 0.4)}")
    if "contraste" in aj:
        eq.append(f"contrast={_n(1 + aj['contraste'] / 100)}")
    if "saturacion" in aj:
        eq.append(f"saturation={_n(1 + aj['saturacion'] / 100)}")
    if "gamma" in aj:
        eq.append(f"gamma={_n(aj['gamma'])}")
    if eq:
        partes.append("eq=" + ":".join(eq))
    if "tono" in aj:
        partes.append(f"hue=h={_n(aj['tono'])}")
    if "temperatura" in aj:
        partes.append(f"colortemperature=temperature={round(6500 - aj['temperatura'] * 25)}")
    if aj.get("desenfoque", 0) > 0:
        partes.append(f"gblur=sigma={_n(aj['desenfoque'])}")
    return ",".join(partes)


def opciones_mpv(imagen: dict[str, float], video: dict[str, float]) -> dict[str, str]:
    """Propiedades de mpv para el vídeo en marcha. Las mismas sirven de opción al arrancar mpvpaper
    y de `set_property` por IPC para cambiarlas en vivo (ver wallpaper.sh)."""
    grafo = filtro_imagen(imagen)
    fps = video.get("fps", 0)
    if fps > 0:
        grafo = ",".join(p for p in (grafo, f"fps=fps={_n(fps)}") if p)
    volumen = video.get("volumen", 0)
    return {
        "speed": _n(video.get("velocidad", 1)),
        "volume": _n(volumen),
        # Sin volumen ni se decodifica el audio (lo de siempre: `no-audio`).
        "aid": "auto" if volumen > 0 else "no",
        "vf": f"lavfi=[{grafo}]" if grafo else "",
        # Los filtros por software necesitan los fotogramas en RAM: con `auto` mpv desactivaría la
        # decodificación por hardware al ver el filtro; `auto-copy` la conserva y copia de vuelta.
        "hwdec": "auto-copy" if grafo else "auto",
    }


def permite_perfil(imagen: dict[str, float]) -> bool:
    """Con desenfoque, el recorte de «perfil» (bordes nítidos del sujeto) no casa con el fondo:
    ese fondo anima con «contagio»."""
    return imagen.get("desenfoque", 0) <= 0
