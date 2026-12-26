"""Las animaciones CSS del shell, sobre la hoja ya compilada.

`animation: … infinite` mantiene el reloj de frames a la tasa del monitor todo el tiempo que se ve
(ags/CLAUDE.md § «Animaciones y límite de fps»): no falla nada, solo gasta. Y una animación sin sus
`@keyframes` se ignora en silencio."""

import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

AGS = Path(__file__).resolve().parents[3] / "ags"


def sin_comentarios(texto):
    return re.sub(r"/\*.*?\*/|(?<![:\"'/])//[^\n]*", "", texto, flags=re.S)


@unittest.skipUnless(shutil.which("sass"), "falta sass")
class Animaciones(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp:
            destino = Path(tmp) / "out.css"
            subprocess.run(["sass", "--quiet", "--no-charset", "--no-source-map", str(AGS / "estilos/style.scss"),
                            str(destino)], check=True, capture_output=True, timeout=60)
            cls.css = sin_comentarios(destino.read_text())
        cls.usos = [v.strip() for v in re.findall(r"(?<![\w-])animation(?:-name)?\s*:\s*([^;}]+)", cls.css)]
        cls.fotogramas = set(re.findall(r"@keyframes\s+([\w-]+)", cls.css))

    def test_ninguna_animacion_es_infinita(self):
        self.assertTrue(self.usos, "no se encontró ninguna: ¿cambió la forma de la hoja?")
        self.assertEqual([u for u in self.usos if "infinite" in u], [], "usa pulsar() o un temporizador con tope")
        self.assertNotRegex(self.css, r"animation-iteration-count\s*:\s*infinite")

    def test_tampoco_el_css_escrito_desde_typescript(self):
        malos = []
        for ruta in AGS.rglob("*.ts*"):
            if "@girs" in ruta.parts or "node_modules" in ruta.parts:
                continue
            if re.search(r"animation[\w-]*\s*:[^;\"'`]*\binfinite\b", sin_comentarios(ruta.read_text())):
                malos.append(str(ruta.relative_to(AGS)))
        self.assertEqual(malos, [])

    def test_cada_animacion_tiene_sus_keyframes_y_cada_keyframes_se_usa(self):
        usadas = set()
        for uso in self.usos:
            for parte in re.sub(r"\([^)]*\)", "", uso).split(","):
                nombres = [p for p in parte.split() if p in self.fotogramas]
                if parte.strip() != "none":
                    self.assertTrue(nombres, f"sin @keyframes: animation: {uso}")
                usadas.update(nombres)
        self.assertEqual(sorted(self.fotogramas - usadas), [], "keyframes que nadie usa")


if __name__ == "__main__":
    unittest.main()
