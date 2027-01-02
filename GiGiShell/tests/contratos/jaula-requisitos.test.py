"""Diagnóstico de PyGObject/Atspi antes de arrancar una jaula."""

import io
import subprocess
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import patch

import _jaula_hyprland as jaula


class Requisitos(unittest.TestCase):
    def test_sonda_distingue_dependencia_ausente_y_errores(self):
        for codigo, disponible in ((0, True), (3, False)):
            with self.subTest(codigo=codigo), patch.object(jaula.subprocess, "run", return_value=SimpleNamespace(
                    returncode=codigo, stderr="")) as ejecutar:
                self.assertEqual(jaula._atspi_disponible(), disponible)
                self.assertEqual(ejecutar.call_args.kwargs["env"], {"PATH": jaula.PATH_JAULA})
        with patch.object(jaula.subprocess, "run", return_value=SimpleNamespace(returncode=1, stderr="error")):
            with self.assertRaisesRegex(RuntimeError, "error"):
                jaula._atspi_disponible()
        with patch.object(jaula.subprocess, "run", side_effect=subprocess.TimeoutExpired("python", 5)):
            with self.assertRaisesRegex(RuntimeError, "5 s"):
                jaula._atspi_disponible()

    def test_sin_atspi_informa_y_respeta_modo_estricto(self):
        for exigir in (False, True):
            with self.subTest(exigir=exigir), patch.dict(jaula.os.environ, {}, clear=True), \
                 patch.object(jaula, "_nodo_render", return_value=(None, False)), \
                 patch.object(jaula, "_atspi_disponible", return_value=False), \
                 patch.object(jaula.shutil, "which", return_value="/bin/falso"), \
                 redirect_stdout(io.StringIO()) as salida:
                with self.assertRaises(SystemExit) as fin:
                    jaula.ejecutar_en_jaula(__file__, programas=(), exigir=exigir, requiere_atspi=True)
                self.assertEqual(fin.exception.code, int(exigir))
                self.assertIn("PyGObject/Atspi-2.0", salida.getvalue())


if __name__ == "__main__":
    unittest.main()
