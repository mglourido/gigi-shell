"""Las propiedades, señales y métodos de widgets que escribe la interfaz existen en el GTK instalado.

Los tests de la interfaz montan los módulos sobre dobles que aceptan cualquier nombre, así que una
propiedad o señal retirada por una actualización pasaría en verde. Aquí se sacan del fuente (JSX,
`new Gtk.X({...})` y las llamadas sobre esa variable) y se preguntan a `gjs`, que solo carga las
clases: sin iniciar GTK, sin crear widgets y sin pantalla."""

import json
import os
import re
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, rompe

INTRINSECOS = {
    "box": "Gtk.Box", "button": "Gtk.Button", "centerbox": "Gtk.CenterBox", "drawingarea": "Gtk.DrawingArea",
    "entry": "Gtk.Entry", "image": "Gtk.Image", "label": "Gtk.Label", "levelbar": "Gtk.LevelBar",
    "menubutton": "Gtk.MenuButton", "overlay": "Gtk.Overlay", "popover": "Gtk.Popover",
    "revealer": "Gtk.Revealer", "scrolledwindow": "Gtk.ScrolledWindow", "slider": "Astal.Slider",
    "stack": "Gtk.Stack", "switch": "Gtk.Switch", "togglebutton": "Gtk.ToggleButton", "window": "Astal.Window",
}
# Los resuelve AGS, no el widget.
DE_AGS = {"$", "$type", "$constructor", "children", "class", "css", "key"}
NOMBRE = re.compile(r"[$A-Za-z_][\w$-]*")


def guiones(nombre):
    return re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", nombre).replace("_", "-").lower()


def saltar(texto, i):
    """`texto[i]` abre una llave: devuelve la posición siguiente a la que la cierra."""
    nivel = 0
    while i < len(texto):
        c = texto[i]
        if c in "\"'`":
            i += 1
            while i < len(texto) and texto[i] != c:
                i += 2 if texto[i] == "\\" else 1
        elif texto.startswith("//", i):
            i = texto.find("\n", i)
        elif texto.startswith("/*", i):
            i = texto.find("*/", i) + 1
        elif c == "{":
            nivel += 1
        elif c == "}":
            nivel -= 1
            if not nivel:
                return i + 1
        i += 1
    return i


def atributos(texto, i):
    """Nombres de los atributos de la etiqueta JSX cuyo nombre acaba en `i`."""
    hallados = []
    while i < len(texto):
        if texto[i].isspace():
            i += 1
        elif texto.startswith("//", i):
            i = texto.find("\n", i)
        elif texto.startswith("/*", i):
            i = texto.find("*/", i) + 2
        elif texto[i] == "{":  # `{...propiedades}`
            i = saltar(texto, i)
        else:
            m = NOMBRE.match(texto, i)
            if not m:
                return hallados
            hallados.append(m[0])
            i = m.end()
            if i < len(texto) and texto[i] == "=":
                i += 1
                if texto[i] == "{":
                    i = saltar(texto, i)
                elif texto[i] in "\"'":
                    i = texto.index(texto[i], i + 1) + 1
    return hallados


def claves(objeto):
    """Claves de primer nivel de un literal `{ a: …, b }`."""
    plano, nivel = [], 0
    for c in objeto[1:-1]:
        nivel += c in "([{"
        nivel -= c in ")]}"
        if not nivel:
            plano.append(c)
    return [m[1] for parte in "".join(plano).split(",") if (m := re.match(r"\s*([A-Za-z_]\w*)\s*(?::|$)", parte))]


def usos():
    """{clase: {"propiedades"|"senales"|"metodos": {nombre: fichero}}}"""
    todo = {}

    def anotar(clase, tipo, nombre, fichero):
        todo.setdefault(clase, {"propiedades": {}, "senales": {}, "metodos": {}})[tipo].setdefault(nombre, fichero)

    for carpeta in ("ags/modulos", "ags/componentes", "ags/servicios"):
        for ruta in sorted((RAIZ / carpeta).rglob("*.ts*")):
            texto = ruta.read_text()
            fichero = str(ruta.relative_to(RAIZ))
            if ruta.suffix == ".tsx":
                for m in re.finditer(r"(?<![\w.$)])<((?:Gtk|Astal)\.[A-Z]\w*|[a-z]+)(?=[\s/>])", texto):
                    clase = m[1] if "." in m[1] else INTRINSECOS.get(m[1])
                    if not clase:
                        continue
                    for nombre in atributos(texto, m.end()):
                        if nombre in DE_AGS:
                            continue
                        if nombre.startswith("onNotify"):
                            anotar(clase, "propiedades", guiones(nombre[8:]), fichero)
                        elif re.match(r"on[A-Z]", nombre):
                            anotar(clase, "senales", guiones(nombre[2:]), fichero)
                        else:
                            anotar(clase, "propiedades", guiones(nombre), fichero)
            for m in re.finditer(r"(?:const|let) (\w+) = new ((?:Gtk|Astal)\.[A-Z]\w*)\(", texto):
                variable, clase = m[1], m[2]
                resto = texto[m.end():].lstrip()
                if resto.startswith("{"):
                    for clave in claves(resto[:saltar(resto, 0)]):
                        anotar(clase, "propiedades", guiones(clave), fichero)
                if len(re.findall(rf"(?:const|let) {variable}\b", texto)) == 1:
                    for llamada in re.finditer(rf"(?<![\w.]){variable}\??\.([a-z]+_\w+|connect)\(", texto):
                        anotar(clase, "metodos", llamada[1], fichero)
                    for senal in re.finditer(rf"(?<![\w.]){variable}\??\.connect\(\"([\w-]+)(?:::([\w-]+))?\"", texto):
                        if senal[1] == "notify" and senal[2]:
                            anotar(clase, "propiedades", senal[2], fichero)
                        else:
                            anotar(clase, "senales", senal[1], fichero)
    return todo


GUION = """
const Gtk = (await import("gi://Gtk?version=4.0")).default
const Astal = (await import("gi://Astal?version=4.0")).default
const GObject = (await import("gi://GObject")).default
const libs = { Gtk, Astal }
const faltan = []
for (const [nombre, pedidos] of Object.entries(PEDIDOS)) {
  const [ns, miembro] = nombre.split(".")
  const clase = libs[ns][miembro]
  if (!clase) { faltan.push([nombre, "clase", "", Object.values(pedidos).flatMap((o) => Object.values(o))[0] ?? ""]); continue }
  for (const [p, f] of Object.entries(pedidos.propiedades))
    if (!GObject.Object.find_property.call(clase, p)) faltan.push([nombre, "propiedad", p, f])
  GObject.Object.find_property.call(clase, "css-classes")  // inicializa la clase para ver sus señales
  for (const [s, f] of Object.entries(pedidos.senales))
    if (!GObject.signal_lookup(s, clase.$gtype)) faltan.push([nombre, "señal", s, f])
  for (const [m, f] of Object.entries(pedidos.metodos))
    if (typeof clase.prototype[m] !== "function") faltan.push([nombre, "método", m, f])
}
print(JSON.stringify(faltan))
"""


class Widgets(unittest.TestCase):
    def test_propiedades_senales_y_metodos(self):
        exigir("gjs")
        pedidos = usos()
        # Si el análisis dejara de encontrar usos, el contrato pasaría sin comprobar nada.
        self.assertGreater(len(pedidos), 15)
        self.assertIn("clicked", pedidos["Gtk.Button"]["senales"])
        self.assertIn("spacing", pedidos["Gtk.Box"]["propiedades"])
        with tempfile.TemporaryDirectory() as casa:
            guion = Path(casa, "widgets.mjs")
            guion.write_text(GUION.replace("PEDIDOS", json.dumps(pedidos)))
            r = correr("gjs", "-m", str(guion), limite=60,
                       entorno={"HOME": casa, "DISPLAY": "", "WAYLAND_DISPLAY": "",
                                "XDG_CACHE_HOME": os.path.join(casa, ".cache")})
        self.assertEqual(r.returncode, 0, r.stderr.strip()[-600:])
        faltan = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertEqual(faltan, [], "\n" + "\n".join(
            f"{clase}: falta {tipo} «{nombre}». {rompe(fichero)}" for clase, tipo, nombre, fichero in faltan))


if __name__ == "__main__":
    unittest.main()
