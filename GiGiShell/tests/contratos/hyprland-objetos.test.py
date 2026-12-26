"""Los campos que el config lee de los objetos de Hyprland, y las claves que consulta, aún existen.

`--verify-config` no los ve: solo se evalúan con ventanas delante, y un campo renombrado no da
error, da `nil` (la regla deja de actuar en silencio). Hyprland publica su API Lua en
`/usr/share/hypr/stubs/hl.meta.lua`; se compara con ella lo que usa el config y lo que finge el
compositor de mentira de `tests/hypr/gigishell/_hl.lua` (si el falso se queda atrás, sus tests
siguen en verde sobre una API que ya no existe)."""

import re
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe, sin_comentarios_lua

STUBS = Path("/usr/share/hypr/stubs/hl.meta.lua")

# clase -> {campo: ficheros del config que lo leen}
CAMPOS = {
    "HL.Window": {
        "address": ["avisos-steam", "reparto-ventanas", "escaner-apps"],
        "class": ["avisos-steam"], "initial_class": ["anclaje-temprano"], "title": ["avisos-steam"],
        "at": ["avisos-steam", "reparto-ventanas"], "size": ["avisos-steam", "reparto-ventanas"],
        "workspace": ["limite-ventanas", "reparto-ventanas", "redimensionar-touchpad"],
        "floating": ["input", "limite-ventanas", "reparto-ventanas"],
        "fullscreen": ["input", "redimensionar-touchpad"],
        "hidden": ["input", "limite-ventanas", "reparto-ventanas"],
        "mapped": ["redimensionar-touchpad"], "pid": ["anclaje-temprano"],
    },
    "HL.Workspace": {
        "id": ["compactar", "escaner-apps", "reparto-ventanas", "limite-ventanas"],
        "special": ["ancla-escritorio", "limite-ventanas", "keybinds"],
        "visible": ["avisos-steam", "reparto-ventanas"], "windows": ["compactar"],
    },
    "HL.Monitor": {"name": ["tapa"], "enabled": ["tapa"]},
    "HL.Vec2": {"x": ["reparto-ventanas", "redimensionar-touchpad"], "y": ["reparto-ventanas"]},
    "HL.NotificationOptions": {"text": ["util"], "timeout": ["util"], "color": ["util"]},
    "HL.TimerOptions": {"timeout": ["blur-suave"], "type": ["blur-suave"]},
    "HL.GetMonitorsOptions": {"all": ["tapa"]},
    "HL.WindowQueryFilter": {"tag": ["vista-en-vivo"]},
}

# Variables que en todo el config nombran siempre el mismo tipo de objeto.
NOMBRES_FIJOS = {"ventana": "HL.Window", "ws": "HL.Workspace"}


def clases():
    """{clase: {campos}} de los stubs, y las claves de `HL.ConfigKey`."""
    if not STUBS.is_file():
        raise unittest.SkipTest("este Hyprland no instala stubs de Lua")
    texto = STUBS.read_text()
    tipos, actual = {}, None
    for linea in texto.splitlines():
        if m := re.match(r"---@class (\S+)", linea):
            actual = tipos.setdefault(m[1], set())
        elif actual is not None and (m := re.match(r"---@field (?:\['([^']+)'\]|(\w+))", linea)):
            actual.add(m[1] or m[2])
        elif not linea.startswith("---"):
            actual = None
    # Algunos métodos van como función suelta (`function __HL_API.on(event, cb) end`).
    for clase, metodo in re.findall(r"(?m)^function __HL_(\w+)\.(\w+)\(", texto):
        tipos.setdefault(f"HL.{clase}", set()).add(metodo)
    bloque = re.search(r"---@alias HL\.ConfigKey\n((?:---\|.*\n)+)", texto)
    return tipos, set(re.findall(r'"([^"]+)"', bloque[1])) if bloque else set()


def modulos():
    return {f.stem: sin_comentarios_lua(f.read_text()) for f in (RAIZ / "hypr/gigishell").glob("*.lua")}


class Objetos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tipos, cls.claves = clases()
        cls.lua = modulos()

    def test_los_campos_que_se_leen_siguen_en_la_api(self):
        for clase, campos in CAMPOS.items():
            self.assertIn(clase, self.tipos, f"los stubs ya no definen {clase}. {rompe('hypr/gigishell/*.lua')}")
            for campo, ficheros in campos.items():
                with self.subTest(clase=clase, campo=campo):
                    rutas = [f"hypr/gigishell/{f}.lua" for f in ficheros]
                    self.assertIn(campo, self.tipos[clase],
                                  f"{clase} ya no tiene `{campo}`: se leería nil sin error. {rompe(*rutas)}")
                    for f in ficheros:  # la tabla no puede quedarse atrás del código
                        self.assertRegex(self.lua[f], rf"\b{campo}\b", f"{f}.lua ya no usa {campo}: actualiza la tabla")

    def test_ningun_campo_nuevo_se_lee_de_algo_que_no_existe(self):
        vistos = 0
        for modulo, texto in self.lua.items():
            for variable, clase in NOMBRES_FIJOS.items():
                for campo in re.findall(rf"(?<![\w.]){variable}\.(\w+)", texto):
                    vistos += 1
                    self.assertIn(campo, self.tipos[clase],
                                  f"{clase} no tiene `{campo}`. {rompe(f'hypr/gigishell/{modulo}.lua')}")
        self.assertGreater(vistos, 10, "la extracción de `ventana.x`/`ws.x` dejó de encontrar nada")

    def test_las_claves_de_get_config(self):
        usadas = {(clave, m) for m, t in self.lua.items() for clave in re.findall(r'get_config\("([^"]+)"\)', t)}
        self.assertTrue(usadas, "ya no se usa hl.get_config: borra este test")
        for clave, modulo in usadas:
            self.assertIn(clave, self.claves, f"la opción `{clave}` ya no existe (get_config daría nil). "
                          + rompe(f"hypr/gigishell/{modulo}.lua"))


SONDA = """
local T = dofile(arg[1])
local m = T.nuevo()
local function volcar(clase, t) for k in pairs(t) do print(clase .. " " .. k) end end
volcar("HL.API", m.hl)
volcar("HL.Window", m.ventana({}))
volcar("HL.Workspace", m.ws(1))
T.fin()
"""


class CompositorDeMentira(unittest.TestCase):
    def test_no_ofrece_nada_que_hyprland_no_tenga(self):
        exigir("lua")
        falso = RAIZ / "tests/hypr/gigishell/_hl.lua"
        if not falso.is_file():
            self.skipTest("sin tests de Hyprland")
        tipos, _ = clases()
        with tempfile.TemporaryDirectory() as tmp:
            sonda = Path(tmp, "sonda.lua")
            sonda.write_text(SONDA)
            r = correr("lua", str(sonda), str(falso))
        self.assertEqual(r.returncode, 0, r.stderr)
        pares = [l.split(" ", 1) for l in r.stdout.splitlines() if l.startswith("HL.")]
        self.assertGreater(len(pares), 30, "la sonda no ha volcado el compositor de mentira")
        sobran = sorted(f"{c}.{k}" for c, k in pares if k not in tipos[c])
        self.assertEqual(sobran, [], "tests/hypr/gigishell/_hl.lua finge una API que este Hyprland no tiene: "
                         "sus tests ya no prueban lo real")


if __name__ == "__main__":
    unittest.main()
