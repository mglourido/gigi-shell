"""
preparacion_fondo.py — de un fondo (imagen o vídeo), qué ficheros se muestran y cuáles se analizan.

Único dueño de esa decisión; la usan `preparar-fondo.py` (wallpaper.sh y AGS) y
`transicion-fondo/perfil.py`. Para un VÍDEO salen dos fotogramas, cada uno con su uso:

  primer   el fotograma con el que arranca el vídeo, a resolución nativa. Es la imagen de llegada de
           la transición: mpvpaper empieza justo en él, así que el relevo no se ve. También es lo que
           awww deja puesto debajo de mpvpaper (si este muere, se ve el fotograma, no negro).
  muestra  un fotograma al 10 % de la duración: lo usan el acento y las miniaturas. No es el primero
           porque muchos vídeos arrancan en negro o con un fundido, y el acento saldría vacío.

Una imagen no necesita nada: se muestra y se analiza tal cual, sin fork.

Caché en ~/.cache/gigishell/fondos-preparados/, con la clave sellada con ruta real + tamaño + mtime
(el patrón de acentoCache.ts y wallpaperThumbs.ts): cambiar el vídeo invalida sus fotogramas. Tope de
tamaño con poda por antigüedad de uso (`usar` renueva la fecha).
"""

from __future__ import annotations

import fcntl
import hashlib
import os
import subprocess
import tempfile

import formatos_fondo as ff

HOME = os.path.expanduser("~")
CACHE = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.join(HOME, ".cache"),
                     "gigishell", "fondos-preparados")
LIMITE_CACHE = 300 * 1024 * 1024
POSICION_MUESTRA = 0.10
# La muestra solo se analiza y se miniaturiza: no hace falta a resolución nativa.
LADO_MUESTRA = 1280
TIEMPO_MAX = 30          # s por orden de ffmpeg/ffprobe: un vídeo corrupto no puede colgar el cambio


class FalloPreparacion(Exception):
    pass


def clave(ruta: str) -> str:
    st = os.stat(ruta)
    texto = os.fsencode(os.path.realpath(ruta)) + f"|{st.st_size}|{int(st.st_mtime)}".encode()
    return hashlib.sha1(texto).hexdigest()[:20]


def rutas_cache(k: str) -> dict[str, str]:
    return {"primer": os.path.join(CACHE, f"{k}-primer.png"),
            "muestra": os.path.join(CACHE, f"{k}-muestra.jpg")}


def _ejecutar(orden: list[str]) -> str:
    try:
        r = subprocess.run(orden, capture_output=True, text=True, timeout=TIEMPO_MAX)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise FalloPreparacion(f"{orden[0]}: {e}") from e
    if r.returncode != 0:
        ultima = (r.stderr.strip().splitlines() or [f"rc {r.returncode}"])[-1]
        raise FalloPreparacion(f"{orden[0]}: {ultima}")
    return r.stdout


def duracion(video: str) -> float:
    """Segundos; 0 si el contenedor no la declara (algunos webm/gif): entonces la muestra es el
    primer fotograma, que es lo único seguro."""
    salida = _ejecutar(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "default=noprint_wrappers=1:nokey=1", video])
    try:
        return max(0.0, float(salida.strip()))
    except ValueError:
        return 0.0


def extraer_fotograma(video: str, destino: str, segundo: float = 0.0, lado_max: int | None = None) -> None:
    """Un fotograma a `destino` (el formato lo da la extensión), escrito de forma atómica."""
    filtros = []
    if lado_max:
        # Solo reduce: `min(…, iw)` deja intactos los vídeos más pequeños que el tope.
        filtros.append(f"scale='if(gt(iw,ih),min({lado_max},iw),-2)':'if(gt(iw,ih),-2,min({lado_max},ih))'")
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(destino), prefix=".tmp-",
                               suffix=os.path.splitext(destino)[1])
    os.close(fd)
    try:
        # `-ss` antes de `-i`: busca por el índice, sin decodificar todo lo anterior.
        orden = ["ffmpeg", "-v", "error", "-y", "-ss", f"{segundo:.3f}", "-i", video,
                 "-frames:v", "1", "-an"]
        if filtros:
            orden += ["-vf", ",".join(filtros)]
        if destino.endswith(".jpg"):
            orden += ["-q:v", "3"]
        _ejecutar(orden + [tmp])
        if os.path.getsize(tmp) == 0:
            raise FalloPreparacion("ffmpeg no sacó ningún fotograma")
        os.replace(tmp, destino)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def _usar(ruta: str) -> None:
    try:
        os.utime(ruta)
    except OSError:
        pass


def podar(conservar: set[str]) -> None:
    try:
        nombres = [n for n in os.listdir(CACHE) if not n.startswith(".")]
    except OSError:
        return
    entradas = []
    for n in nombres:
        p = os.path.join(CACHE, n)
        try:
            st = os.stat(p)
            entradas.append((st.st_mtime, st.st_size, p))
        except OSError:
            pass
    total = sum(e[1] for e in entradas)
    for _, tam, p in sorted(entradas):
        if total <= LIMITE_CACHE:
            break
        if p in conservar:
            continue
        try:
            os.unlink(p)
            total -= tam
        except OSError:
            pass


def preparar(ruta: str) -> dict[str, str]:
    """{"tipo", "mostrar", "primer", "muestra"}. Lanza FalloPreparacion si un vídeo no se deja leer."""
    if not os.path.isfile(ruta):
        raise FalloPreparacion(f"no existe: {ruta}")
    if not ff.es_video(ruta):
        return {"tipo": "imagen", "mostrar": ruta, "primer": ruta, "muestra": ruta}

    k = clave(ruta)
    destinos = rutas_cache(k)
    os.makedirs(CACHE, exist_ok=True)
    # Un cerrojo por vídeo: wallpaper.sh y el acento de AGS piden lo mismo casi a la vez, y sin él
    # los dos lanzarían ffmpeg sobre el mismo fichero.
    with open(os.path.join(CACHE, f".{k}.cerrojo"), "w") as cerrojo:
        fcntl.flock(cerrojo, fcntl.LOCK_EX)
        if not os.path.exists(destinos["primer"]):
            extraer_fotograma(ruta, destinos["primer"])
        if not os.path.exists(destinos["muestra"]):
            seg = duracion(ruta) * POSICION_MUESTRA
            extraer_fotograma(ruta, destinos["muestra"], seg, LADO_MUESTRA)
    try:
        os.unlink(os.path.join(CACHE, f".{k}.cerrojo"))
    except OSError:
        pass
    for p in destinos.values():
        _usar(p)
    podar(set(destinos.values()))
    return {"tipo": "video", "mostrar": ruta, **destinos}
