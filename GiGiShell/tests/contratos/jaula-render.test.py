"""El preflight de las jaulas distingue nodos ausentes, denegados y accesibles."""

import errno
import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock, patch

import _jaula_hyprland as jaula


class Render(unittest.TestCase):
    def test_busca_otro_nodo_si_el_primero_no_tiene_permiso(self):
        nodos = [Mock(is_char_device=lambda: True), Mock(is_char_device=lambda: True)]
        with patch.object(jaula.Path, "glob", return_value=nodos), \
             patch("builtins.sorted", return_value=nodos), \
             patch.object(jaula.os, "open", side_effect=[PermissionError(errno.EACCES, "denegado"), 42]), \
             patch.object(jaula.os, "close") as cerrar:
            nodo, denegado = jaula._nodo_render()
        self.assertEqual(nodo, str(nodos[1]))
        self.assertTrue(denegado)
        cerrar.assert_called_once_with(42)

    def test_no_oculta_otros_errores_del_dispositivo(self):
        nodo = Mock(is_char_device=lambda: True)
        with patch.object(jaula.Path, "glob", return_value=[nodo]), \
             patch.object(jaula.os, "open", side_effect=OSError(errno.EIO, "fallo")):
            with self.assertRaises(OSError):
                jaula._nodo_render()

    def test_diagnostico_respeta_la_jaula_estricta(self):
        for exigir in (False, True):
            with self.subTest(exigir=exigir), patch.dict(jaula.os.environ, {}, clear=True), \
                 patch.object(jaula, "_nodo_render", return_value=(None, True)), \
                 patch.object(jaula.shutil, "which", return_value="/bin/falso"), \
                 redirect_stdout(io.StringIO()) as salida:
                with self.assertRaises(SystemExit) as fin:
                    jaula.ejecutar_en_jaula(__file__, programas=(), exigir=exigir)
                self.assertEqual(fin.exception.code, int(exigir))
                self.assertIn("permiso para abrir un nodo de render DRM", salida.getvalue())


if __name__ == "__main__":
    unittest.main()
