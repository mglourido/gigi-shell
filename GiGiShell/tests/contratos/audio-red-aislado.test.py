"""El contrato de NetworkManager distingue falta de dispositivos de formato incorrecto."""

import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

espec = importlib.util.spec_from_file_location("audio_red", Path(__file__).with_name("audio-red.test.py"))
audio_red = importlib.util.module_from_spec(espec)
espec.loader.exec_module(audio_red)


class Dispositivos(unittest.TestCase):
    def comprobar(self, respuestas):
        caso = audio_red.NetworkManager("test_dispositivos_en_modo_terse")
        with patch.object(audio_red, "salida", side_effect=respuestas):
            caso.test_dispositivos_en_modo_terse()

    def test_sin_dispositivos_se_omite(self):
        with self.assertRaises(unittest.SkipTest):
            self.comprobar([""])

    def test_formato_incorrecto_falla(self):
        with self.assertRaises(AssertionError):
            self.comprobar(["interfaz-sin-tipo\n"])

    def test_dispositivo_valido_se_comprueba(self):
        self.comprobar(["eth0:ethernet\n", "eth0:connected:full\n", "perfil\n"])


if __name__ == "__main__":
    unittest.main()
