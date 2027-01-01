"""El selector de apps de rofi: toggle, relevo de otro rofi y cómo se le pasa el lanzador.

`rofi`, `pgrep` y `pkill` son falsos."""

import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
SCRIPT = RAIZ / "hypr/scripts/rofi-launch.py"

FALSO = """#!{python}
import json, os, pathlib, re, sys
base = pathlib.Path(os.environ["BASE"])
nombre, args = os.path.basename(sys.argv[0]), sys.argv[1:]
with (base / "llamadas").open("a") as f:
    f.write(json.dumps([nombre, *args]) + "\\n")
abierto = base / "abierto"   # línea de comando del rofi que hay en pantalla
if nombre in ("pgrep", "pkill"):
    propio = args[:1] == ["-u"]
    if propio:
        args = args[2:]
    elif (base / "ajeno").exists():   # el rofi de otro usuario: se ve, pero no se puede matar
        sys.exit(0 if nombre == "pgrep" else 1)
    linea = abierto.read_text() if abierto.exists() else None
    casa = linea is not None and (args[0] == "-x" or re.search(args[1], linea))
    if casa and nombre == "pkill":
        abierto.unlink()
    sys.exit(0 if casa else 1)
"""


class Pruebas(unittest.TestCase):
    def correr(self, abierto=None, comando=None, estado=0, ajeno=False):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        d = Path(temporal.name)
        for nombre in ("rofi", "pgrep", "pkill"):
            (d / nombre).write_text(FALSO.format(python=sys.executable))
            (d / nombre).chmod(0o755)
        (d / "bash").symlink_to(shutil.which("bash"))
        if abierto:
            (d / "abierto").write_text(abierto)
        if ajeno:
            (d / "ajeno").touch()
        r = subprocess.run(comando or [sys.executable, "-B", str(SCRIPT)], timeout=30,
                           env={"PATH": str(d), "HOME": str(d), "BASE": str(d)})
        self.assertEqual(r.returncode, estado)
        llamadas = [json.loads(l) for l in (d / "llamadas").read_text().splitlines()]
        return llamadas, [l for l in llamadas if l[0] == "rofi"]

    def test_con_el_selector_abierto_lo_cierra_y_no_abre_otro(self):
        llamadas, rofi = self.correr(abierto="rofi -show drun -display-drun x")
        self.assertEqual(rofi, [])
        self.assertIn("pkill", [l[0] for l in llamadas])

    def test_con_otro_rofi_abierto_lo_releva(self):
        llamadas, rofi = self.correr(abierto="rofi -dmenu -display-columns 2")
        nombres = [l[0] for l in llamadas]
        self.assertEqual(len(rofi), 1)
        self.assertLess(nombres.index("pkill"), nombres.index("rofi"))

    def test_el_rofi_de_otro_usuario_no_impide_abrir_el_propio(self):
        _, rofi = self.correr(ajeno=True)
        self.assertEqual(len(rofi), 1)

    def test_lanza_por_el_lanzador_anclado_y_con_el_patron_compartido(self):
        _, (rofi,) = self.correr()
        opciones = dict(zip(rofi, rofi[1:]))
        lanzador = shlex.quote(str(SCRIPT.with_name("lanzar-anclado.py")))
        self.assertEqual(opciones["-run-command"], f"{lanzador} --argv {{cmd}}")
        self.assertEqual(opciones["-run-shell-command"], f"{lanzador} --argv {{terminal}} -e {{cmd}}")
        self.assertIn("configuration { drun { gio-launch: false; } }", rofi)
        self.assertEqual(rofi[:3], ["rofi", "-show", "drun"])

    def test_control_reconoce_solo_el_lanzador_para_orion(self):
        for linea, estado in (("/usr/bin/rofi -show drun", 0), ("rofi -dmenu -display-columns 2", 1)):
            with self.subTest(linea=linea):
                self.correr(abierto=linea, comando=[str(SCRIPT.with_name("rofi-control.sh")), "abierto", "apps"],
                            estado=estado)


if __name__ == "__main__":
    unittest.main()
