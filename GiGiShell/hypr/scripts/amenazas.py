"""
amenazas.py — avisa antes de lanzar algo que el antivirus tiene marcado.

Lo usa `lanzar-anclado.py`, por donde pasan Orion y rofi. Lee el historial que escribe
gigishell-eventd (`~/.config/gigishell/antivirus.json`, `eventd/src/cola.rs`), busca en el comando
las rutas a archivos y, si una es una amenaza sin ignorar o está en la carpeta donde se marcó una,
pregunta con rofi. No analiza nada: lo que no está marcado se lanza sin más.

Dos fallos, dos respuestas opuestas:
  - No se puede saber si hay amenazas (sin historial, ilegible, un error aquí): se lanza.
  - Hay una y no se puede preguntar (sin rofi, sin pantalla): NO se lanza y se notifica.
"""

import html
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime
from urllib.parse import unquote, urlsplit

CONFIG = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
HISTORIAL = os.path.join(CONFIG, "gigishell", "antivirus.json")
TIPOS = os.path.join(os.path.dirname(os.path.realpath(__file__)), "../../ags/config/tipos-amenaza.json")

# `sh -c 'env X=1 sh -c "…"'`: más niveles de comillas que estos no los escribe nadie.
MAX_ANIDADO = 4
# Un rofi que «se cancela» antes de esto no ha llegado a verse: ha fallado (también sale con 1).
MINIMO_HUMANO_S = 0.2

# Los colores van por estado (`normal`, `alternate`, `selected`): el tema de fábrica pinta las filas
# alternas de otro color, y con dos opciones «Continuar» parecía la elegida.
TEMA = """
window { width: 720px; }
mainbox { children: [ message, listview ]; }
message { padding: 14px; border: 0px; background-color: transparent; }
textbox { text-color: #cdd6f4ff; background-color: transparent; }
listview { columns: 2; lines: 1; fixed-height: true; scrollbar: false; spacing: 10px; padding: 0px 14px 14px; border: 0px; }
element { padding: 8px; border-radius: 4px; }
element normal.normal, element alternate.normal { background-color: #45475aff; text-color: #cdd6f4ff; }
element selected.normal { background-color: #b4befeff; text-color: #11111bff; }
element-text { horizontal-align: 0.5; background-color: transparent; text-color: inherit; }
"""


# ── Qué archivos nombra un comando ───────────────────────────────────────────

def trocear(linea):
    """Palabras de una línea de shell, con los operadores (`;`, `&&`) sueltos."""
    try:
        lector = shlex.shlex(linea, posix=True, punctuation_chars=True)
        lector.whitespace_split = True
        lector.commenters = ""
        return list(lector)
    except ValueError:
        return linea.split()


def palabras(args, nivel=0):
    """Todas las palabras del comando, también las de dentro de un `sh -c '…'`."""
    salida = []
    for a in args:
        salida.append(a)
        if nivel < MAX_ANIDADO and re.search(r"[\s;&|]", a):
            dentro = trocear(a)
            if dentro != [a]:
                salida += palabras(dentro, nivel + 1)
    return salida


def ruta_de_windows(texto, prefijo):
    r"""`Z:\home\u\x.exe` → su ruta real, por las unidades del prefijo de Wine."""
    m = re.match(r"^([a-zA-Z]:)[\\/]+(.*)$", texto, re.S)
    if not m:
        return None
    unidad, resto = m[1].lower(), re.sub(r"\\+", "/", m[2])
    raiz = os.path.join(prefijo, "dosdevices", unidad)
    if unidad == "z:" and not os.path.exists(raiz):
        raiz = "/"
    return os.path.join(raiz, resto)


def archivos_de(args):
    """Rutas reales de los archivos que nombra `args` (lo que recibe `lanzar-anclado.py`)."""
    argv = args[1:] if args[:1] == ["--argv"] else trocear(" ".join(args))
    if argv[:2] == ["dolphin", "--select"]:
        return []  # «Mostrar ubicación»: enseña el archivo, no lo abre
    todas = palabras(argv)

    asignaciones = dict(p.split("=", 1) for p in todas if re.match(r"^\w+=", p))
    prefijo = os.path.expanduser(asignaciones.get("WINEPREFIX") or os.environ.get("WINEPREFIX") or "~/.wine")
    carpetas = [os.getcwd(), os.path.expanduser("~")]
    for orden, destino in zip(todas, todas[1:]):
        if orden == "cd":
            carpetas.append(os.path.join(carpetas[0], os.path.expandvars(os.path.expanduser(destino))))

    encontrados = []
    for p in todas:
        # `VAR=/ruta` y `--opcion=/ruta` valen por la palabra entera y por lo que sigue al `=`.
        for texto in ([p, p.split("=", 1)[1]] if "=" in p else [p]):
            if texto.startswith("file://"):
                texto = unquote(urlsplit(texto).path)
            texto = os.path.expandvars(os.path.expanduser(texto))
            if not texto or "\0" in texto:
                continue
            candidatas = [os.path.join(c, texto) for c in carpetas]
            candidatas.append(ruta_de_windows(texto, prefijo))
            if "/" not in texto:
                candidatas.append(shutil.which(texto))
            for c in candidatas:
                if c and os.path.isfile(c):
                    real = os.path.realpath(c)
                    if real not in encontrados:
                        encontrados.append(real)
    return encontrados


# ── Qué tiene marcado el antivirus ───────────────────────────────────────────

def ruta_guardada(entrada):
    """La ruta de una entrada; `rutaHex` son sus bytes cuando no es UTF-8."""
    if isinstance(entrada.get("rutaHex"), str):
        return os.fsdecode(bytes.fromhex(entrada["rutaHex"]))
    return entrada["ruta"]


def amenazas_vigentes():
    try:
        with open(HISTORIAL, encoding="utf-8") as f:
            crudas = json.load(f)["amenazas"]
    except (OSError, ValueError, KeyError, TypeError):
        return []
    vigentes = []
    for a in crudas if isinstance(crudas, list) else []:
        try:
            if a.get("ignorada") is True or a.get("resuelta") is True:
                continue
            carpeta = a.get("carpeta")
            vigentes.append({
                "ruta": os.path.realpath(ruta_guardada(a)),
                "carpeta": os.path.realpath(ruta_guardada(carpeta)) if carpeta else None,
                "firma": str(a.get("firma") or "?"),
                "interno": a.get("interno"),
                "fecha": a.get("fecha"),
                "antivirus": "VirusTotal" if a.get("antivirus") == "virustotal" else "ClamAV",
            })
        except (AttributeError, KeyError, TypeError, ValueError):
            continue  # una entrada ilegible no tapa a las demás
    return vigentes


def buscar(archivos, vigentes):
    """(archivo, amenaza, ¿es él mismo?) del caso más grave, o `None`."""
    for f in archivos:
        for a in vigentes:
            if f == a["ruta"]:
                return f, a, True
    for f in archivos:
        for a in vigentes:
            if a["carpeta"] and f.startswith(a["carpeta"].rstrip("/") + "/"):
                return f, a, False
    return None


# ── El aviso ─────────────────────────────────────────────────────────────────

def nombre_amenaza(firma):
    """«Troyano (Win.Trojan.Agent-1)»; misma lista que `nombreAmenaza` de AGS."""
    try:
        with open(TIPOS, encoding="utf-8") as f:
            for patron, nombre in json.load(f):
                if re.search(patron, firma, re.I):
                    return f"{nombre} ({firma})"
    except (OSError, ValueError, TypeError, re.error):
        pass
    return firma


def corta(ruta):
    casa = os.path.expanduser("~")
    visible = "~" + ruta[len(casa):] if ruta.startswith(casa + "/") else ruta
    return visible.encode("utf-8", "replace").decode()


def mensaje(archivo, amenaza, es_el):
    """Texto del diálogo, en marcado de Pango."""
    e = lambda x: html.escape(str(x), quote=False)
    tipo = f"<b>{e(nombre_amenaza(amenaza['firma']))}</b>"
    try:
        fecha = datetime.fromtimestamp(amenaza["fecha"]).strftime(" · %d/%m/%Y %H:%M")
    except (TypeError, ValueError, OverflowError, OSError):
        fecha = ""
    if es_el:
        lineas = ["<b>El antivirus detectó una amenaza en este archivo</b>", e(corta(archivo)), "", tipo + fecha]
    else:
        lineas = ["<b>Este archivo está en una carpeta donde se detectó una amenaza</b>", e(corta(archivo)), "",
                  tipo + fecha, "En: " + e(corta(amenaza["ruta"]))]
        if not os.path.exists(amenaza["ruta"]):
            lineas.append("Ese archivo ya no está ahí.")
    if amenaza["interno"]:
        lineas.append("Dentro: " + e(amenaza["interno"]))
    lineas.append("Detectado por " + amenaza["antivirus"])
    return "\n".join(lineas)


def preguntar(texto):
    """`True` continuar, `False` cancelar, `None` si el diálogo no ha podido salir."""
    pid = os.path.join(os.environ.get("XDG_RUNTIME_DIR") or "/tmp", "rofi-amenaza.pid")
    inicio = time.monotonic()
    try:
        # Con su propio fichero de pid: el rofi desde el que se lanza puede no haber salido aún, y
        # dos con el mismo se estorban («Rofi already running?»).
        r = subprocess.run(
            ["rofi", "-dmenu", "-pid", pid, "-format", "i", "-no-custom", "-selected-row", "0",
             "-kb-move-char-back", "Control+b", "-kb-move-char-forward", "Control+f",
             "-kb-row-left", "Left", "-kb-row-right", "Right",
             # Un clic elige y acepta. Sin `-hover-select`: el ratón quieto encima marcaría «Continuar».
             "-me-select-entry", "", "-me-accept-entry", "MousePrimary",
             "-mesg", texto, "-theme-str", TEMA],
            input="Cancelar\nContinuar\n", capture_output=True, text=True)
    except OSError:
        return None
    if r.returncode == 0:
        return r.stdout.strip() == "1"
    if time.monotonic() - inicio < MINIMO_HUMANO_S:
        print("amenazas.py: rofi:", r.stderr.strip(), file=sys.stderr)
        return None
    return False


def notificar(archivo, amenaza):
    try:
        subprocess.run(
            ["notify-send", "-a", "Antivirus", "-u", "critical",
             "-h", "string:x-gigishell-source:system", "-h", "string:x-gigishell-event:analisis.lanzamiento-detenido",
             "No se ha lanzado", f"{corta(archivo)}: el antivirus marcó {nombre_amenaza(amenaza['firma'])} y no se "
             "pudo preguntar. Para lanzarlo, ignora la amenaza en Ajustes > Seguridad > Antivirus."],
            timeout=5)
    except (OSError, subprocess.SubprocessError):
        pass


def permite_lanzar(args):
    """¿Se puede lanzar el comando? Pregunta solo si toca algo marcado."""
    try:
        vigentes = amenazas_vigentes()
        caso = buscar(archivos_de(args), vigentes) if vigentes else None
    except Exception as e:  # sin saberlo, la app se abre: ver la cabecera
        print("amenazas.py:", e, file=sys.stderr)
        return True
    if caso is None:
        return True
    respuesta = preguntar(mensaje(*caso))
    if respuesta is None:
        notificar(caso[0], caso[1])
    return respuesta is True
