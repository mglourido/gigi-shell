#!/usr/bin/env python3
# La mascota versionada (lagarto.png y lagarto.json) debe ser lo que dibuja su generador: si
# divergen (retoque a mano, numpy o Pillow que redondean distinto) el siguiente regenerado la
# cambia sin avisar. Sin numpy o Pillow no se comprueba nada: el shell no los necesita.
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[5] / "ags/modulos/mascotas/assets"

try:
    import numpy  # noqa: F401
    from PIL import Image
except ImportError:
    Image = None


@unittest.skipIf(Image is None, "faltan numpy o Pillow")
class GeneradorLagarto(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        copia = Path(cls.tmp.name) / "generar_lagarto.py"
        shutil.copy(ASSETS / copia.name, copia)
        subprocess.run([sys.executable, "-B", str(copia)], check=True, cwd=cls.tmp.name)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_medidas_y_duraciones(self):
        generado = json.loads((Path(self.tmp.name) / "lagarto.json").read_text())
        self.assertEqual(generado, json.loads((ASSETS / "lagarto.json").read_text()))

    def test_la_hoja_es_identica_pixel_a_pixel(self):
        with Image.open(Path(self.tmp.name) / "lagarto.png") as nueva, Image.open(ASSETS / "lagarto.png") as actual:
            self.assertEqual(nueva.size, actual.size)
            self.assertEqual(nueva.convert("RGBA").tobytes(), actual.convert("RGBA").tobytes())


if __name__ == "__main__":
    unittest.main()
