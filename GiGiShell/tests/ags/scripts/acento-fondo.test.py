"""El extractor de acentos como lo llama el shell: proceso, stdout, stderr y código de salida."""

import colorsys
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
SCRIPT = RAIZ / "ags/scripts/acento-fondo.py"
PARAMETROS = json.loads((RAIZ / "ags/config/acento-parametros.json").read_text())["parametros"]
TEMAS = ["#08080c", "#181820", "#202020"]

try:
    from PIL import Image
except ImportError:
    Image = None


def luminancia(hexa):
    def canal(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (canal(int(hexa[i:i + 2], 16)) for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contraste(a, b):
    claro, oscuro = sorted((luminancia(a), luminancia(b)), reverse=True)
    return (claro + 0.05) / (oscuro + 0.05)


@unittest.skipIf(Image is None, "falta Pillow")
class PruebasAcento(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.d = Path(temporal.name)

    def imagen(self, *colores, nombre="a.png"):
        im = Image.new("RGB", (40 * len(colores), 40))
        for i, color in enumerate(colores):
            im.paste(color, (40 * i, 0, 40 * (i + 1), 40))
        ruta = self.d / nombre
        im.save(ruta)
        return ruta

    def correr(self, ruta, *opciones):
        return subprocess.run([sys.executable, str(SCRIPT), str(ruta), *opciones],
                              capture_output=True, text=True, timeout=60)

    def paleta(self, ruta, *opciones):
        r = self.correr(ruta, *opciones)
        self.assertEqual(r.returncode, 0, r.stderr)
        acentos = json.loads(r.stdout)["acentos"]
        self.assertEqual(len(acentos), 3)
        for color in acentos:
            self.assertRegex(color, r"^#[0-9a-f]{6}$")
        return acentos

    def test_se_lee_sobre_cualquier_fondo_de_la_barra(self):
        ruta = self.imagen("#600000", "#000070", "#004000")
        for tema in TEMAS:
            for color in self.paleta(ruta, f"--fondo-barra={tema}"):
                self.assertGreaterEqual(contraste(color, tema), 4.4, f"{color} sobre {tema}")

    def test_cada_formato_y_modo_de_imagen_da_el_mismo_color(self):
        """JPEG entra por `draft`, paleta y alfa se convierten: salta si Pillow cambia alguno."""
        base = Image.new("RGB", (400, 300), "#1060d0")
        casos = {"a.jpg": base, "a.webp": base, "a.gif": base, "p.png": base.convert("P"),
                 "rgba.png": base.convert("RGBA"), "cmyk.jpg": base.convert("CMYK")}
        for nombre, imagen in casos.items():
            with self.subTest(nombre):
                imagen.save(self.d / nombre)
                color = self.paleta(self.d / nombre)[0]
                tono = colorsys.rgb_to_hsv(*(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)))[0]
                self.assertTrue(0.5 < tono < 0.7, f"{nombre}: {color} no es azul")

    def test_un_parametro_fuera_de_rango_se_acota(self):
        ruta = self.imagen("#b01030", "#1060d0")
        for clave, fuera, extremo in (("contrasteMin", 1e9, "max"), ("satMin", -5, "min")):
            self.assertEqual(self.paleta(ruta, f'--parametros={{"{clave}":{fuera}}}'),
                             self.paleta(ruta, f'--parametros={{"{clave}":{PARAMETROS[clave][extremo]}}}'))

    def test_un_solo_tono_da_tres_acentos_distintos(self):
        acentos = self.paleta(self.imagen("#b01030"))
        self.assertEqual(len(set(acentos)), 3)
        tono = colorsys.rgb_to_hsv(*(int(acentos[0][i:i + 2], 16) / 255 for i in (1, 3, 5)))[0]
        self.assertTrue(tono > 0.9 or tono < 0.1, f"el principal no es rojo: {acentos[0]}")

    def test_sin_color_no_se_inventa_y_se_marca_como_cacheable(self):
        # #010000 tiene saturación 1.0 y el beige pasa de sobra el croma: ninguno tiene acento.
        for color in ("#808080", "#010000", "#f0ebd8"):
            r = self.correr(self.imagen(color))
            self.assertEqual((r.returncode, r.stdout, r.stderr.strip()), (1, "", "sin-acento"), color)

    def test_los_fallos_del_entorno_no_llevan_la_marca(self):
        rota = self.d / "sin-acento.png"
        rota.write_bytes(b"\x89PNG a medias")
        buena = self.imagen("#b01030")
        casos = [(rota,), (self.d / "no-existe.png",), (buena, "--fondo-barra=negro"),
                 (buena, "--parametros={"), (buena, '--parametros={"otra":1}'),
                 (buena, '--parametros={"satMin":true}'), (buena, "--parametros=[]")]
        for caso in casos:
            r = self.correr(*caso)
            self.assertEqual((r.returncode, r.stdout), (1, ""), caso)
            self.assertTrue(r.stderr.strip(), caso)
            self.assertNotIn("sin-acento", r.stderr, caso)

    def test_los_extremos_de_los_deslizadores_siguen_dando_hex_validos(self):
        ruta = self.imagen("#0000a0", "#a00000")
        for extremo in ("min", "max"):
            args = {clave: d[extremo] for clave, d in PARAMETROS.items()}
            # Los que filtran candidatos, en su valor de fábrica: en el extremo no queda ninguno.
            args.update({c: d["valor"] for c, d in PARAMETROS.items() if d["grupo"] == "candidatos"})
            self.paleta(ruta, f"--parametros={json.dumps(args)}", "--fondo-barra=#202020")


if __name__ == "__main__":
    unittest.main()
