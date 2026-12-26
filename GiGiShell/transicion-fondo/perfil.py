#!/usr/bin/env python3
"""Mapas de la transición «perfil» (ver transicion-fondo/CLAUDE.md). Portado de `wallfx` (pocket-dots).

El personaje del fondo NUEVO se recorta con BiRefNet y se sacan dos mapas que el binario Rust lee:
lo lejos que está cada píxel de la silueta (para trazar el contorno y rellenarla hacia dentro),
por dónde va cada punto del contorno (para dibujarlo como un trazo) y en qué orden llega el resto
(hacia fuera del personaje). Un fondo sin personaje claro se queda con contagio.

    perfil.py estado IMG...       JSON para Ajustes > Wallpapers (solo biblioteca estándar)
    perfil.py preparar IMG...     prepara los mapas de esas imágenes si no los tienen
    perfil.py usar IMG si|no      saca o mete esa imagen en la lista de exclusión
    perfil.py olvidar IMG         borra la caché de esa imagen (vuelve a «sin preparar»)
    perfil.py mover VIEJA NUEVA…  traslada caché y exclusión de fondos que han cambiado de sitio (por pares)
    perfil.py vaciar              borra la caché de mapas
    perfil.py instalar            crea el venv y baja el modelo (~570 MB en total)
    perfil.py desinstalar         borra el venv y el modelo

NADA lo lanza solo: el usuario prepara los fondos que quiere desde Ajustes > Wallpapers. El recorte
(BiRefNet) pide ~7,5 GB de RAM durante ~7 s (medido en un Ryzen de 12 hilos; con onnxruntime sin
arena sigue en 6,7 GB, OpenVINO en 5 GB tardando el doble, e ISNet —1 GB— recortaba mal), así que
`preparar` se niega (código 4) sin RAM_NECESARIA disponible.

Solo los fondos CON personaje guardan mapas (~2,5 MB); los demás, una marca de unos bytes para no
recortarlos otra vez. La caché tiene tope (LIMITE_CACHE): se borra primero lo que hace más que no
se usa (el binario renueva la fecha de la marca cada vez que la usa).

Códigos de salida: 0 bien · 2 uso · 3 el modelo no está instalado (`perfil:sin-modelo` en stderr)
· 4 no hay RAM suficiente (`perfil:sin-ram`).

La clave de caché (FNV-1a de «ruta real|tamaño|mtime») la calcula igual `src/perfil.rs`.
"""
import fcntl
import json
import os
import re
import sys

HOME = os.path.expanduser("~")
CACHE = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.join(HOME, ".cache"),
                     "gigishell", "transicion-perfil")
DATOS = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.join(HOME, ".local", "share"),
                     "gigishell", "perfil")
VENV_PY = os.path.join(DATOS, "venv", "bin", "python")
MODELO = os.path.join(DATOS, "birefnet-general-lite.onnx")
# El mismo modelo y la misma suma que rembg 2.0.88 (sessions/birefnet_general_lite.py).
MODELO_URL = ("https://github.com/danielgatis/rembg/releases/download/v0.0.0/"
              "BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx")
MODELO_MD5 = "4fab47adc4ff364be1713e97b7e66334"
SIN_PERFIL = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(HOME, ".config"),
                          "gigishell", "fondos-sin-perfil.txt")

LIMITE_CACHE = 100 * 1024 * 1024
RAM_NECESARIA = 9 * 1024 ** 3      # pico medido de 7,5 GB, con margen
MAPA_MAX = 1280     # lado largo de los mapas (el shader los interpola)
SD_RANGO = 16.0     # distancia con signo guardada en ±16 px de mapa alrededor del contorno
ANCHO = 48.0        # distancia exterior ancha, en px de mapa


def clave(ruta, st=None):
    """`st` solo para una ruta que ya no existe (ver `mover`)."""
    st = st or os.stat(ruta)
    # Bytes de la ruta tal cual (fsencode), como `as_bytes()` en Rust: un nombre no UTF-8 casa igual.
    texto = os.fsencode(os.path.realpath(ruta)) + f"|{st.st_size}|{int(st.st_mtime)}".encode()
    h = 0xcbf29ce484222325
    for b in texto:
        h = ((h ^ b) * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF
    return f"{h:016x}"


def excluidos():
    """Rutas reales (una por línea) que van con contagio aunque el modelo vea algo: encuentra
    ALGO en casi cualquier imagen (un puente, un edificio) y perfilarlo parece un error."""
    try:
        with open(SIN_PERFIL, encoding="utf-8") as f:
            return {l.strip() for l in f if l.strip() and not l.startswith("#")}
    except OSError:
        return set()


def ram_disponible():
    try:
        with open("/proc/meminfo") as f:
            for linea in f:
                if linea.startswith("MemAvailable:"):
                    return int(linea.split()[1]) * 1024
    except (OSError, ValueError):
        pass
    return 0


def sin_modelo():
    # Ajustes lo distingue por esta marca: `execAsync` de AGS entrega stderr, no el código.
    print("perfil:sin-modelo", file=sys.stderr)
    return 3


def escribir_atomico(destino, escribir):
    tmp = f"{destino}.{os.getpid()}.tmp"
    try:
        escribir(tmp)
        os.replace(tmp, destino)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


# ───────────────────────────── recorte ─────────────────────────────

def mascara(im):
    """Máscara del personaje, 0..1, al tamaño de `im`. El preprocesado es el de rembg
    (BaseSession.normalize + BiRefNetSessionGeneral.predict): 1024², /max, media y desviación de
    ImageNet, sigmoide y normalización min-max."""
    import numpy as np
    import onnxruntime as ort
    from PIL import Image
    opciones = ort.SessionOptions()
    # La mitad de los núcleos: va a nice 19, pero no hace falta acaparar la máquina.
    opciones.intra_op_num_threads = max(1, (os.cpu_count() or 2) // 2)
    sesion = ort.InferenceSession(MODELO, opciones, providers=["CPUExecutionProvider"])
    x = np.asarray(im.resize((1024, 1024), Image.Resampling.LANCZOS), np.float32)
    x = x / max(float(x.max()), 1e-6)
    x = (x - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    salida = sesion.run(None, {sesion.get_inputs()[0].name: x})[0][0, 0]
    del sesion
    p = 1.0 / (1.0 + np.exp(-salida))
    p = (p - p.min()) / max(float(p.max() - p.min()), 1e-6)
    m = Image.fromarray((p * 255).astype(np.uint8), "L").resize(im.size, Image.Resampling.LANCZOS)
    return np.asarray(m, np.float32) / 255.0


def ruido_valor(rng, w, h, escala):
    import numpy as np
    nx, ny = int(w / escala) + 3, int(h / escala) + 3
    red = rng.random((ny, nx))
    xs, ys = np.arange(w) / escala, np.arange(h) / escala
    ix, iy = xs.astype(int), ys.astype(int)
    fx, fy = xs - ix, ys - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    arriba = red[iy][:, ix] * (1 - fx) + red[iy][:, ix + 1] * fx
    abajo = red[iy + 1][:, ix] * (1 - fx) + red[iy + 1][:, ix + 1] * fx
    return arriba * (1 - fy)[:, None] + abajo * fy[:, None]


def imagen_de(fondo):
    """Lo que se recorta: la imagen tal cual o, si es un vídeo, su PRIMER fotograma (a resolución
    nativa): es la imagen de llegada de la transición (hypr/scripts/lib/preparacion_fondo.py). La
    clave sigue siendo la del vídeo, que es lo que el binario recibe en `--clave-de`."""
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "hypr", "scripts", "lib"))
    import formatos_fondo
    if not formatos_fondo.es_video(fondo):
        return fondo
    import preparacion_fondo
    return preparacion_fondo.preparar(fondo)["primer"]


def mapas(img, k):
    """(campo, linea) como arrays RGB8, o None si la imagen no tiene un personaje claro."""
    import cv2
    import numpy as np
    from PIL import Image

    im = Image.open(imagen_de(img)).convert("RGB")
    im.thumbnail((MAPA_MAX, MAPA_MAX))
    m = mascara(im)
    h, w = m.shape
    b = (m > 0.5).astype(np.uint8)
    # Motas de primer plano fuera: se dibujarían como puntos por toda la pantalla.
    n, etiquetas, stats, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
    quedan = np.zeros(n, bool)
    quedan[1:] = stats[1:, cv2.CC_STAT_AREA] >= 0.002 * w * h
    b = quedan[etiquetas].astype(np.uint8)
    cubre = float(b.mean())
    dudoso = float(((m > 0.1) & (m < 0.9)).mean())
    # Un personaje ocupa parte de la imagen, no casi toda (el modelo llama primer plano al póster
    # entero) ni una miga, y el modelo está seguro de él.
    if not (0.008 <= cubre <= 0.72 and dudoso <= 0.06):
        return None

    dentro = cv2.distanceTransform(b, cv2.DIST_L2, 5)
    fuera = cv2.distanceTransform(1 - b, cv2.DIST_L2, 5)
    sd = fuera - dentro                                   # > 0 fuera del personaje
    # Hacia dentro: 0 en la silueta, 1 en su punto más hondo.
    hondo = np.clip(dentro / max(np.percentile(dentro[b > 0], 99), 1.0), 0, 1)

    # Hacia fuera: distancia al personaje, deformada con ruido para que el frente no sea una copia
    # de la silueta, y ordenada por área como el contagio.
    rng = np.random.default_rng(int(k[:8], 16))
    ruido = 0.6 * ruido_valor(rng, w, h, w / 9.0) + 0.4 * ruido_valor(rng, w, h, w / 28.0)
    deformada = fuera * (0.75 + 0.5 * ruido) + ruido * 0.08 * max(w, h)
    exterior = b == 0
    orden = np.zeros((h, w), np.float32)
    vals = deformada[exterior]
    puesto = np.empty(vals.size)
    puesto[np.argsort(vals, kind="stable")] = np.arange(vals.size)
    orden[exterior] = puesto / max(vals.size - 1, 1)

    # A lo largo del contorno: cada uno se dibuja desde su punto más alto, con dos plumas que
    # giran en sentidos opuestos y se encuentran en el lado contrario.
    borde = np.zeros((h, w), np.uint8)
    param = np.zeros((h, w), np.float32)
    contornos, _ = cv2.findContours(b, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
    for c in contornos:
        # Contornos diminutos (huecos entre llamas) se dibujarían antes que nada como puntos sueltos.
        if len(c) < 40 or abs(cv2.contourArea(c)) < 0.0008 * w * h:
            continue
        c = c[:, 0, :]
        seg = np.sqrt((np.diff(c, axis=0, append=c[:1]) ** 2).sum(1))
        s = np.concatenate([[0], np.cumsum(seg)[:-1]])
        largo = s[-1] + seg[-1]
        s = (s - s[np.argmin(c[:, 1])]) % largo
        p = np.minimum(s, largo - s) / (largo / 2)
        # Donde el personaje se sale de la imagen el contorno va por el marco: ahí no hay línea.
        p[(c[:, 0] <= 1) | (c[:, 0] >= w - 2) | (c[:, 1] <= 1) | (c[:, 1] >= h - 2)] = -1
        borde[c[:, 1], c[:, 0]] = 1
        param[c[:, 1], c[:, 0]] = p
    linea_r = np.zeros((h, w), np.uint8)
    if borde.any():
        # Cada píxel cercano toma el parámetro del punto de contorno más próximo.
        _, lab = cv2.distanceTransformWithLabels(1 - borde, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        ys, xs = np.nonzero(borde)
        tabla = np.concatenate([[0], param[ys, xs]])
        cerca = np.abs(sd) < SD_RANGO
        v = tabla[lab[cerca]]
        linea_r[cerca] = np.where(v < 0, 0, np.clip(v * 255, 1, 255)).astype(np.uint8)

    campo = np.zeros((h, w, 3), np.uint8)
    campo[..., 0] = np.clip(fuera / ANCHO * 255, 0, 255)
    campo[..., 1] = np.clip(hondo * 255, 0, 255)
    campo[..., 2] = np.clip((sd + SD_RANGO) / (2 * SD_RANGO) * 255, 0, 255)
    # La línea lleva además el orden exterior como superficie lisa de 16 bits (G alto, B bajo).
    liso = cv2.GaussianBlur(orden, (0, 0), 4.0)
    q = np.clip(liso * 65535.0 + 0.5, 0, 65535).astype(np.uint16)
    linea = np.zeros((h, w, 3), np.uint8)
    linea[..., 0] = linea_r
    linea[..., 1] = q >> 8
    linea[..., 2] = q & 255
    return campo, linea


# ───────────────────────────── caché ─────────────────────────────

def tamano_entrada(base):
    total = 0
    for sufijo in (".json", "-campo.png", "-linea.png"):
        try:
            total += os.path.getsize(base + sufijo)
        except OSError:
            pass
    return total


def podar(conservar):
    """Deja la caché por debajo de LIMITE_CACHE borrando las entradas usadas hace más tiempo."""
    entradas = []
    for nombre in os.listdir(CACHE):
        if nombre.endswith(".json"):
            base = os.path.join(CACHE, nombre[:-5])
            try:
                entradas.append((os.path.getmtime(base + ".json"), base))
            except OSError:
                pass
    total = sum(tamano_entrada(b) for _, b in entradas)
    for _, base in sorted(entradas):
        if total <= LIMITE_CACHE:
            break
        if base in conservar:
            continue
        total -= tamano_entrada(base)
        for sufijo in ("-campo.png", "-linea.png", ".json"):    # la marca, la última
            try:
                os.unlink(base + sufijo)
            except OSError:
                pass


def preparar(imagenes):
    # La lista de exclusión no cuenta aquí: decide si se USA el perfil, no si se prepara.
    os.makedirs(CACHE, exist_ok=True)
    pendientes = []
    for img in imagenes:
        if not os.path.isfile(img):
            continue
        k = clave(img)
        if not os.path.exists(os.path.join(CACHE, k + ".json")):
            pendientes.append((img, k))
    if not pendientes:
        return 0
    if not os.path.exists(MODELO):
        return sin_modelo()
    # Un recorte a la vez: varios cambios seguidos esperan en cola en vez de cargar el modelo
    # (~1–2 GB) a la vez. Cada uno vuelve a mirar la caché al entrar.
    cerrojo = open(os.path.join(CACHE, ".cerrojo"), "w")
    fcntl.flock(cerrojo, fcntl.LOCK_EX)
    from PIL import Image
    hechos = set()
    fallos = 0
    for img, k in pendientes:
        base = os.path.join(CACHE, k)
        if os.path.exists(base + ".json"):
            continue
        # Se mira con el cerrojo ya cogido: lo que libere el recorte anterior cuenta.
        if ram_disponible() < RAM_NECESARIA:
            print("perfil:sin-ram", file=sys.stderr)
            return 4
        try:
            r = mapas(img, k)
        except Exception as e:                      # una imagen rota no para las demás
            print(f"perfil: {img}: {e}", file=sys.stderr)
            fallos += 1
            continue
        if r is not None:
            for sufijo, arr in (("-campo.png", r[0]), ("-linea.png", r[1])):
                escribir_atomico(base + sufijo, lambda t, a=arr: Image.fromarray(a, "RGB").save(t, "PNG"))
        meta = json.dumps({"img": img, "ok": r is not None})
        escribir_atomico(base + ".json", lambda t: open(t, "w").write(meta))
        hechos.add(base)
    podar(hechos)
    # Con 0, Ajustes no se entera: el fondo seguiría «sin preparar» sin un solo aviso.
    return 1 if fallos else 0


def venv_roto():
    """Tras una actualización mayor de Python el enlace del venv sigue valiendo (apunta al python del
    sistema), pero sus paquetes quedan en lib/python<anterior> y no importa nada."""
    real = os.path.basename(os.path.realpath(VENV_PY))
    venv = os.path.dirname(os.path.dirname(VENV_PY))
    return bool(re.fullmatch(r"python\d+\.\d+t?", real)) and not os.path.isdir(os.path.join(venv, "lib", real))


def venv_listo():
    return os.path.exists(VENV_PY) and not venv_roto()


def estado(imagenes):
    sin = excluidos()
    fondos = []
    for img in imagenes:
        try:
            base = os.path.join(CACHE, clave(img))
        except OSError:
            continue
        try:
            with open(base + ".json") as f:
                ok = json.load(f).get("ok")
            tiene = ok and os.path.exists(base + "-campo.png") and os.path.exists(base + "-linea.png")
            e = "perfil" if tiene else ("contagio" if not ok else "pendiente")
        except (OSError, ValueError, AttributeError):
            e = "pendiente"
        fondos.append({"ruta": img, "estado": e, "usar": os.path.realpath(img) not in sin})
    try:
        cache = sum(os.path.getsize(os.path.join(CACHE, n)) for n in os.listdir(CACHE))
    except OSError:
        cache = 0
    print(json.dumps({
        "instalado": venv_listo() and os.path.exists(MODELO),
        "cacheBytes": cache, "limiteBytes": LIMITE_CACHE,
        "ramDisponible": ram_disponible(), "ramNecesaria": RAM_NECESARIA,
        "fondos": fondos,
    }))
    return 0


def leer_exclusion():
    try:
        with open(SIN_PERFIL, encoding="utf-8") as f:
            return f.read().splitlines()
    except OSError:
        return ["# Fondos que cambian con contagio aunque tengan personaje (Ajustes > Wallpapers)."]


def escribir_exclusion(lineas):
    os.makedirs(os.path.dirname(SIN_PERFIL), exist_ok=True)
    texto = "\n".join(lineas) + "\n"
    escribir_atomico(SIN_PERFIL, lambda t: open(t, "w", encoding="utf-8").write(texto))


def usar(img, si):
    """Reescribe la lista conservando comentarios y el orden del resto."""
    ruta = os.path.realpath(img)
    lineas = [l for l in leer_exclusion() if l.strip() != ruta]
    if not si:
        lineas.append(ruta)
    escribir_exclusion(lineas)
    return 0


def olvidar(img):
    base = os.path.join(CACHE, clave(img))
    for sufijo in (".json", "-campo.png", "-linea.png"):
        try:
            os.unlink(base + sufijo)
        except OSError:
            pass
    return 0


def mover(rutas):
    """La clave lleva la ruta, y mover un fichero conserva tamaño y fecha: se recalcula la vieja y se
    renombra, en vez de volver a recortar (~7,5 GB de RAM por fondo)."""
    for vieja, nueva in zip(rutas[::2], rutas[1::2]):
        try:
            st = os.stat(nueva)
            origen, destino = (os.path.join(CACHE, clave(r, st)) for r in (vieja, nueva))
        except OSError:
            continue
        for sufijo in ("-campo.png", "-linea.png", ".json"):    # la marca, la última
            try:
                os.replace(origen + sufijo, destino + sufijo)
            except OSError:
                pass
    reales = {os.path.realpath(v): os.path.realpath(n) for v, n in zip(rutas[::2], rutas[1::2])}
    lineas = leer_exclusion()
    nuevas = [reales.get(l.strip(), l) for l in lineas]
    if nuevas != lineas:
        escribir_exclusion(nuevas)
    return 0


def vaciar():
    import shutil
    shutil.rmtree(CACHE, ignore_errors=True)
    return 0


def desinstalar():
    import shutil
    shutil.rmtree(DATOS, ignore_errors=True)
    return 0


def instalar():
    import hashlib
    import subprocess
    import urllib.request
    os.makedirs(DATOS, exist_ok=True)
    venv = os.path.dirname(os.path.dirname(VENV_PY))
    if os.path.exists(VENV_PY) and venv_roto():
        import shutil
        shutil.rmtree(venv)
    if not os.path.exists(VENV_PY):
        subprocess.run([sys.executable, "-m", "venv", venv], check=True)
    subprocess.run([VENV_PY, "-m", "pip", "install", "-q", "--upgrade",
                    "onnxruntime", "opencv-python-headless", "numpy", "pillow"], check=True)
    if not os.path.exists(MODELO):
        tmp = MODELO + ".part"
        print("Bajando el modelo (~230 MB)…")
        urllib.request.urlretrieve(MODELO_URL, tmp)
        md5 = hashlib.md5()
        with open(tmp, "rb") as f:
            for bloque in iter(lambda: f.read(1 << 20), b""):
                md5.update(bloque)
        if md5.hexdigest() != MODELO_MD5:
            os.unlink(tmp)
            print("perfil: el modelo bajado no coincide con su suma md5", file=sys.stderr)
            return 1
        os.replace(tmp, MODELO)
    print(f"Listo: {DATOS}")
    return 0


def main(argv):
    orden, resto = (argv[0], argv[1:]) if argv else ("", [])
    if orden == "instalar":
        return instalar()
    if orden == "desinstalar":
        return desinstalar()
    if orden == "olvidar" and len(resto) == 1:
        return olvidar(resto[0])
    if orden == "mover" and resto and len(resto) % 2 == 0:
        return mover(resto)
    if orden == "vaciar":
        return vaciar()
    if orden == "estado":
        return estado(resto)
    if orden == "usar" and len(resto) == 2 and resto[1] in ("si", "no"):
        return usar(resto[0], resto[1] == "si")
    if argv[:1] == ["preparar"] and len(argv) > 1:
        # Las dependencias viven en su venv: si este python no lo es, se le cede el proceso.
        # ⚠️ Por `sys.prefix`, NO por `realpath(sys.executable)`: el python de un venv es un
        # enlace al del sistema, las dos rutas reales coinciden y nunca se cedía (sin cv2).
        if os.path.realpath(sys.prefix) != os.path.realpath(os.path.dirname(os.path.dirname(VENV_PY))):
            if not venv_listo():
                return sin_modelo()
            os.execv(VENV_PY, [VENV_PY, os.path.abspath(__file__), *argv])
        return preparar(argv[1:])
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
