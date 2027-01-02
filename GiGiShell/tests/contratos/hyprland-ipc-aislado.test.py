"""El contrato IPC distingue una sesión sin monitores de respuestas inválidas."""

import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

espec = importlib.util.spec_from_file_location("hyprland_ipc", Path(__file__).with_name("hyprland-ipc.test.py"))
ipc = importlib.util.module_from_spec(espec)
espec.loader.exec_module(ipc)


class SinMonitor(unittest.TestCase):
    def ejecutar(self, nombre, respuestas):
        caso = ipc.Consultas(nombre)
        with patch.object(ipc, "hyprctl_json", side_effect=respuestas):
            getattr(caso, nombre)()

    def test_sin_monitores_se_omite(self):
        with self.assertRaises(unittest.SkipTest):
            self.ejecutar("test_monitores", [[], []])

    def test_respuesta_invalida_sigue_fallando(self):
        with self.assertRaises(AssertionError):
            self.ejecutar("test_monitores", [{}, []])
        with self.assertRaises(AssertionError):
            self.ejecutar("test_monitores", [[{"id": 1}], []])

    def test_escritorios_vacios_solo_se_omiten_sin_monitor(self):
        with self.assertRaises(unittest.SkipTest):
            self.ejecutar("test_escritorios", [[], []])
        with self.assertRaises(AssertionError):
            self.ejecutar("test_escritorios", [[], [{"id": 1}]])

    def test_escritorio_activo_vacio_solo_se_omite_sin_monitor(self):
        with self.assertRaises(unittest.SkipTest):
            self.ejecutar("test_ventana_y_escritorio_activos", [{}, {}, []])
        with self.assertRaises(AssertionError):
            self.ejecutar("test_ventana_y_escritorio_activos", [{}, {}, [{"id": 1}]])


if __name__ == "__main__":
    unittest.main()
