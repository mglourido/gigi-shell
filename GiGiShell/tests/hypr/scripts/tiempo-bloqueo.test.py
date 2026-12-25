"""La tarjeta del tiempo solo aparece con ubicación permitida y válida."""

import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch


RUTA = Path(__file__).resolve().parents[3].joinpath("hypr/scripts", "tiempo-bloqueo.py")
ESPECIFICACION = importlib.util.spec_from_file_location("tiempo_bloqueo", RUTA)
modulo = importlib.util.module_from_spec(ESPECIFICACION)
ESPECIFICACION.loader.exec_module(modulo)


class PruebasPermisoTiempo(unittest.TestCase):
    def test_permiso_y_coordenadas_requeridos(self):
        coordenadas = {"latitude": 40.42, "longitude": -3.70}
        self.assertIsNone(modulo.ubicacion_permitida({"locationAllowed": False, "location": coordenadas}))
        self.assertIsNone(modulo.ubicacion_permitida({"locationAllowed": True, "location": {}}))
        self.assertIsNone(modulo.ubicacion_permitida({
            "locationAllowed": True, "location": {"latitude": 100, "longitude": -3.70},
        }))
        self.assertEqual(modulo.ubicacion_permitida({"locationAllowed": True, "location": coordenadas}),
                         (40.42, -3.70))

class PruebasSalidaTiempo(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.casa = Path(temporal.name)
        self.config = self.casa / "gigishell/datetime.json"
        self.config.parent.mkdir()
        self.permiso = {"locationAllowed": True, "location": {"latitude": 1.5, "longitude": 2.5}}

    def main(self, respuesta):
        salida = io.StringIO()
        falso = {"side_effect": respuesta} if isinstance(respuesta, Exception) else \
            {"return_value": io.BytesIO(respuesta.encode())}
        with patch.object(modulo, "CONFIG", self.config), redirect_stdout(salida), \
             patch.object(modulo.urllib.request, "urlopen", **falso) as red:
            modulo.main()
        return salida.getvalue().strip(), red

    def test_texto_de_la_tarjeta_y_fallos_de_la_red(self):
        self.config.write_text(json.dumps(self.permiso))
        bien = '{"current": {"temperature_2m": 21.4, "weather_code": 3}}'
        self.assertEqual(self.main(bien)[0], "21 °C  ·  Nublado")
        for mal in (OSError("sin red"), TimeoutError(), "<html>", "{}",
                    '{"current": {"temperature_2m": null, "weather_code": 3}}',
                    '{"current": {"temperature_2m": 3, "weather_code": "3"}}'):
            self.assertEqual(self.main(mal)[0], "Tiempo no disponible", mal)

    def test_sin_permiso_no_se_consulta_la_red(self):
        self.config.write_text(json.dumps({**self.permiso, "locationAllowed": False}))
        texto, red = self.main("{}")
        self.assertEqual(texto, "")
        red.assert_not_called()

    def test_disponible_es_el_codigo_que_mira_bloquear_sh(self):
        def codigo():
            return subprocess.run([sys.executable, "-B", str(RUTA), "disponible"], timeout=30,
                                  env={"HOME": str(self.casa), "XDG_CONFIG_HOME": str(self.casa)},
                                  capture_output=True).returncode
        self.assertEqual(codigo(), 1)
        for texto, esperado in ((json.dumps(self.permiso), 0), ("{roto", 1), ("{}", 1)):
            self.config.write_text(texto)
            self.assertEqual(codigo(), esperado, texto)


if __name__ == "__main__":
    unittest.main()
