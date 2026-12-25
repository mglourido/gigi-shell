"""El selector como lo llaman wallpaper.sh y el planificador de AGS: stdout y código de salida."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "hypr/scripts/wallpaper-select.py"


class Pruebas(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.d = Path(temporal.name)
        self.fondos = self.d / "Wallpapers"
        self.videos = self.d / "videos"
        self.fondos.mkdir()
        self.videos.mkdir()
        self.entorno = {"PATH": os.environ["PATH"], "HOME": str(self.d),
                        "GIGISHELL_WALLPAPER_DIR": str(self.fondos),
                        "GIGISHELL_WALLPAPER_VIDEO_DIR": str(self.videos),
                        "GIGISHELL_WALLPAPER_CONFIG": str(self.d / "wallpapers.json"),
                        "GIGISHELL_WALLPAPER_STATE": str(self.d / "wallpaper.json"),
                        "GIGISHELL_WALLPAPER_NOW": "08:00"}

    def guardar(self, nombre, datos):
        (self.d / nombre).write_text(datos if isinstance(datos, str) else json.dumps(datos))

    def correr(self, *args):
        r = subprocess.run([sys.executable, "-B", str(SCRIPT), *args], env=self.entorno,
                           capture_output=True, text=True, timeout=30)
        return r.returncode, r.stdout.removesuffix("\n")

    def test_salida_de_cada_orden(self):
        suelto, variante = f"{self.fondos}/un fondo.PNG", str(self.videos / "v.mp4")
        Path(suelto).touch()
        Path(variante).touch()
        self.guardar("wallpapers.json", {"grupos": [{"id": "g", "tramos": [{"start": "07:00", "paths": [variante]}]}],
                                         "franjas": [{"id": "dia", "start": "07:00"}]})
        # Un fondo suelto sale con el grupo vacío: el tabulador va delante.
        self.guardar("wallpaper.json", {"current": variante, "currentGroup": "g"})
        self.assertEqual(self.correr("pick"), (0, f"\t{suelto}"))
        self.assertEqual(self.correr("auto"), (0, ""))               # ya está puesto: no repintar
        self.assertEqual(self.correr("grupo", "g"), (0, f"g\t{variante}"))
        self.assertEqual(self.correr("grupo", "no-existe"), (1, ""))
        self.assertEqual(self.correr("grupo"), (1, ""))
        self.assertEqual(self.correr("inventada")[0], 2)
        self.guardar("wallpaper.json", {"current": "/borrado", "currentGroup": "", "randomOnStart": False})
        self.assertIn(self.correr("auto")[1], (f"\t{suelto}", f"g\t{variante}"))
        self.guardar("wallpaper.json", {"current": suelto, "randomOnStart": False})
        self.assertEqual(self.correr("boot"), (0, f"\t{suelto}"))
        codigo, segundos = self.correr("next-change")
        self.assertEqual(codigo, 0)
        self.assertTrue(23 * 3600 - 60 < int(segundos) <= 23 * 3600, segundos)

    def test_json_corrupto_se_ignora_y_sin_fondos_sale_con_1(self):
        self.guardar("wallpapers.json", "{a medias")
        self.guardar("wallpaper.json", "[1]")
        self.assertEqual(self.correr("boot"), (1, ""))
        self.assertEqual(self.correr("next-change"), (1, ""))
        (self.fondos / "a.jpg").touch()
        self.assertEqual(self.correr("boot"), (0, f"\t{self.fondos}/a.jpg"))


if __name__ == "__main__":
    unittest.main()
