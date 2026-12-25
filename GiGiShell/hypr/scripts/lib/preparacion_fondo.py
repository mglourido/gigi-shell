"""
preparacion_fondo.py — de un fondo (imagen o vídeo), qué ficheros se muestran y cuáles se analizan.

Único dueño de esa decisión; la usan `preparar-fondo.py` (wallpaper.sh y AGS) y
`transicion-fondo/perfil.py`. Para un VÍDEO salen dos fotogramas, cada uno con su uso:

  primer   el fotograma con el que arranca el vídeo, a resolución nativa. Es la imagen de llegada de
           la transición: mpvpaper empieza justo en él, así que el relevo no se ve. También es lo que
           awww deja puesto debajo de mpvpaper (si este muere, se ve el fotograma, no negro).
  muestra  un fotograma al 10 % de la duración: lo usan el acento y las miniaturas. No es el primero
           porque muchos vídeos arrancan en negro o con un fundido, y el acento saldría vacío.

Una imagen sin ajustes no necesita nada: se muestra y se analiza tal cual, sin fork. Con corrección
de imagen (su ficha en Orion, `ajustes_fondo.py`) se genera una copia ajustada, y eso es lo que se
muestra, se analiza y se miniaturiza. Un vídeo con corrección lleva el mismo filtro en sus fotogramas
y en mpv (`mpv` en la salida), así que la imagen de llegada casa con el vídeo.

Caché en ~/.cache/gigishell/fondos-preparados/, con la clave sellada con ruta real + tamaño + mtime
(el patrón de acentoCache.ts y wallpaperThumbs.ts) y un resumen del filtro si lo hay: cambiar el vídeo
o la corrección da otra entrada. Tope de tamaño con poda por antigüedad de uso (`usar` renueva la fecha).
"""

from __future__ import annotations

import fcntl
import hashlib
import os
import subprocess
import tempfile

import ajustes_fondo as af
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


def _sufijo(filtro: str) -> str:
    """Cada corrección distinta es otra entrada de la caché: volver a una ya vista no regenera nada."""
    return "-" + hashlib.sha1(filtro.encode()).hexdigest()[:10] if filtro else ""


def rutas_cache(k: str, filtro: str = "") -> dict[str, str]:
    f = _sufijo(filtro)
    return {"primer": os.path.join(CACHE, f"{k}{f}-primer.png"),
            "muestra": os.path.join(CACHE, f"{k}{f}-muestra.jpg")}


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


def extraer_fotograma(video: str, destino: str, segundo: float = 0.0, lado_max: int | None = None,
                      filtro: str = "") -> None:
    """Un fotograma a `destino` (el formato lo da la extensión), escrito de forma atómica. También
    vale para una imagen (un «vídeo» de un fotograma): así sale su copia ajustada."""
    filtros = [filtro] if filtro else []
    if lado_max:
        # Solo reduce: `min(…, iw)` deja intactos los vídeos más pequeños que el tope.
        filtros.append(f"scale='if(gt(iw,ih),min({lado_max},iw),-2)':'if(gt(iw,ih),-2,min({lado_max},ih))'")
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(destino), prefix=".tmp-",
                               suffix=os.path.splitext(destino)[1])
    os.close(fd)
    try:
        # `-ss` antes de `-i`: busca por el índice, sin decodificar todo lo anterior. Solo si hace
        # falta: con una imagen (la copia ajustada), un `-ss 0` deja a ffmpeg sin fotograma que sacar
        # en un JPEG («Output file is empty»), sin error. `-update 1`: un solo fichero, no una serie.
        orden = ["ffmpeg", "-v", "error", "-y"]
        if segundo > 0:
            orden += ["-ss", f"{segundo:.3f}"]
        orden += ["-i", video, "-frames:v", "1", "-update", "1", "-an"]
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


def _con_cerrojo(k: str, trabajo) -> None:
    os.makedirs(CACHE, exist_ok=True)
    # Un cerrojo por fondo: wallpaper.sh y el acento de AGS piden lo mismo casi a la vez, y sin él
    # los dos lanzarían ffmpeg sobre el mismo fichero.
    with open(os.path.join(CACHE, f".{k}.cerrojo"), "w") as cerrojo:
        fcntl.flock(cerrojo, fcntl.LOCK_EX)
        trabajo()
    try:
        os.unlink(os.path.join(CACHE, f".{k}.cerrojo"))
    except OSError:
        pass


def preparar(ruta: str, imagen: dict | None = None, video: dict | None = None) -> dict:
    """{"tipo", "mostrar", "primer", "muestra", "perfil"} y, para un vídeo, "mpv" (propiedades de mpv).
    `imagen`/`video`: ajustes ya normalizados (`ajustes_fondo`); sin ellos, el fondo tal cual (lo que
    pide «perfil», cuyo recorte no depende del color). Lanza FalloPreparacion si no se deja leer."""
    imagen = imagen or {}
    video = video or {}
    if not os.path.isfile(ruta):
        raise FalloPreparacion(f"no existe: {ruta}")
    filtro = af.filtro_imagen(imagen)
    perfil = af.permite_perfil(imagen)
    if not ff.es_video(ruta):
        if not filtro:
            return {"tipo": "imagen", "mostrar": ruta, "primer": ruta, "muestra": ruta, "perfil": perfil}
        k = clave(ruta)
        ajustada = os.path.join(CACHE, f"{k}{_sufijo(filtro)}-ajustada.png")
        _con_cerrojo(k, lambda: os.path.exists(ajustada) or extraer_fotograma(ruta, ajustada, filtro=filtro))
        _usar(ajustada)
        podar({ajustada})
        return {"tipo": "imagen", "mostrar": ajustada, "primer": ajustada, "muestra": ajustada, "perfil": perfil}

    k = clave(ruta)
    destinos = rutas_cache(k, filtro)

    def trabajo() -> None:
        if not os.path.exists(destinos["primer"]):
            extraer_fotograma(ruta, destinos["primer"], filtro=filtro)
        if not os.path.exists(destinos["muestra"]):
            seg = duracion(ruta) * POSICION_MUESTRA
            try:
                extraer_fotograma(ruta, destinos["muestra"], seg, LADO_MUESTRA, filtro=filtro)
            except FalloPreparacion:
                if seg <= 0:
                    raise
                # Puede no haber ningún fotograma a partir de `seg` (gif fijo, clip de un solo
                # fotograma): sin este repliegue el fondo entero no se aplicaba.
                extraer_fotograma(ruta, destinos["muestra"], 0.0, LADO_MUESTRA, filtro=filtro)

    _con_cerrojo(k, trabajo)
    for p in destinos.values():
        _usar(p)
    podar(set(destinos.values()))
    return {"tipo": "video", "mostrar": ruta, **destinos, "perfil": perfil,
            "mpv": af.opciones_mpv(imagen, video)}
