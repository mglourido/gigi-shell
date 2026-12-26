"""`barrido.py`, la herramienta con la que se calibran los umbrales: sigue arrancando contra el
motor actual y, con lo que viene de fábrica, sus tablas dicen lo que cita la documentación."""

import os
import re
import subprocess
import sys
import unittest
from pathlib import Path

GESTOS = Path(__file__).resolve().parents[4] / "hypr/scripts/gestos"


class Barrido(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        r = subprocess.run([sys.executable, "-B", str(GESTOS / "barrido.py")], capture_output=True, text=True,
                           timeout=60, stdin=subprocess.DEVNULL)
        assert r.returncode == 0, r.stderr[-800:]
        cls.texto = r.stdout

    def fila(self, titulo):
        """La fila del tiempo muerto de fábrica en la tabla que sigue a `titulo`."""
        fabrica = float(re.search(r"cooldown_swipe\s+([\d.]+)", self.texto)[1])
        tabla = self.texto[self.texto.index(titulo):]
        cabecera = re.search(r"cooldown \|(.*)", tabla)[1].split()
        valores = re.search(rf"(?m)^\s+{fabrica:.2f} \|(.*)$", tabla)
        self.assertIsNotNone(valores, f"la tabla ya no barre el valor de fábrica ({fabrica})")
        return dict(zip(cabecera, valores[1].split()))

    def test_el_regreso_de_la_mano_no_dispara_el_gesto_contrario(self):
        fila = self.fila("Regresos que disparan por error")
        self.assertGreaterEqual(len(fila), 5)
        self.assertEqual(set(fila.values()), {"D"}, fila)

    def test_dos_gestos_opuestos_se_pueden_encadenar_con_un_respiro(self):
        fila = self.fila("Encadenar derecha")
        self.assertEqual((fila["0.40s"], fila["0.60s"]), ("D,I", "D,I"), fila)


if __name__ == "__main__":
    unittest.main()
