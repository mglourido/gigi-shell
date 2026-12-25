"""El camino de lanzamiento de Orion y rofi: la app se abre siempre, salvo que el antivirus lo impida.

`hyprctl` es falso y no hay sesión: se comprueba lo que llega al shell."""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[3] / "hypr/scripts"
sys.path.insert(0, str(SCRIPTS))
especificacion = importlib.util.spec_from_file_location("lanzar_anclado", SCRIPTS / "lanzar-anclado.py")
lanzar = importlib.util.module_from_spec(especificacion)
especificacion.loader.exec_module(lanzar)

# Comillas de los dos tipos, barras, `]]`, saltos de línea y UTF-8.
RARO = ["a b", "it's", 'di"go', "c\\d\\n", "]] x", "uno\ndos\r", "$HOME;`id`", "ñ"]


class Pruebas(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.d = Path(temporal.name)
        parche = mock.patch.dict(os.environ, {"HOME": temporal.name, "XDG_CONFIG_HOME": temporal.name,
                                              "XDG_RUNTIME_DIR": temporal.name})
        historial = mock.patch.object(lanzar.amenazas, "HISTORIAL", f"{temporal.name}/antivirus.json")
        for p in (parche, historial):
            p.start()
            self.addCleanup(p.stop)
        os.environ.pop("HYPRLAND_INSTANCE_SIGNATURE", None)

    def falso(self, nombre, cuerpo):
        ruta = self.d / nombre
        ruta.write_text(f"#!{sys.executable}\nimport json, os, sys\n{cuerpo}\n")
        ruta.chmod(0o755)
        os.environ["PATH"] = f"{self.d}:{os.environ['PATH']}"
        return str(ruta)

    def test_argv_de_rofi_llega_entero_y_en_su_carpeta(self):
        volcar = self.falso("volcar", "print(json.dumps([os.getcwd(), sys.argv[1:]]))")
        carpeta = self.d / "Path con ' espacios"
        carpeta.mkdir()
        anterior = os.getcwd()
        os.chdir(carpeta)
        try:
            cmd, argv = lanzar.comando(["--argv", volcar, *RARO])
        finally:
            os.chdir(anterior)
        r = subprocess.run(["sh", "-c", cmd], capture_output=True, text=True, timeout=30)
        self.assertEqual(json.loads(r.stdout), [os.path.realpath(carpeta), RARO])
        self.assertEqual(argv, [volcar, *RARO])

    def test_linea_de_orion_y_vacios(self):
        self.assertEqual(lanzar.comando(["env A='x y'", "app"]), ("env A='x y' app", ["env", "A=x y", "app"]))
        self.assertEqual(lanzar.comando(["app 'sin cerrar"]), ("app 'sin cerrar", []))
        for vacio in ([], ["  "], ["--argv"]):
            self.assertEqual(lanzar.comando(vacio)[0], "", vacio)

    @unittest.skipIf(shutil.which("lua") is None, "falta lua")
    def test_el_literal_lua_devuelve_el_comando_byte_a_byte(self):
        for texto in [*RARO, " ".join(RARO), "\\", "'"]:
            programa = f"io.write({lanzar.anclaje._literal_lua(texto)})"
            r = subprocess.run(["lua", "-"], input=programa.encode(), capture_output=True, timeout=30)
            self.assertEqual(r.stdout, texto.encode(), r.stderr)

    def test_la_regla_solo_vale_si_hyprctl_contesta_ok(self):
        # hyprctl sale con 0 también cuando rechaza el dispatch: manda el stdout.
        for salida, esperado in (("ok", True), ("error: invalid dispatcher", False)):
            self.falso("hyprctl", f"print({salida!r})")
            self.assertEqual(lanzar.lanzar_con_regla("app", 2), esperado, salida)
        for especial in (-98, None):
            self.assertFalse(lanzar.lanzar_con_regla("app", especial))

    def test_sin_hyprland_la_app_se_abre_igual(self):
        marca = self.d / "abierta"
        with mock.patch.object(sys, "argv", ["x", f": > '{marca}'"]):
            self.assertEqual(lanzar.main(), 0)
        limite = time.monotonic() + 10
        while not marca.exists() and time.monotonic() < limite:
            time.sleep(0.02)
        self.assertTrue(marca.exists())

    def test_frenado_por_el_antivirus_sale_con_0_y_no_lanza(self):
        """Con otro código, Orion caería a su `sh -c` y abriría justo lo que se ha frenado."""
        with mock.patch.object(sys, "argv", ["x", "app"]), \
             mock.patch.object(lanzar.amenazas, "permite_lanzar", return_value=False), \
             mock.patch.object(lanzar, "lanzar_normal") as normal, \
             mock.patch.object(lanzar, "lanzar_con_regla") as regla:
            self.assertEqual(lanzar.main(), 0)
        normal.assert_not_called()
        regla.assert_not_called()


if __name__ == "__main__":
    unittest.main()
