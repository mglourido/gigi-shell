"""Qué archivos nombra un comando, cuáles están marcados y qué se hace si no se puede preguntar."""

import json
import os
import shlex
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "hypr/scripts"))
import amenazas


class Pruebas(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        self.casa = os.path.realpath(temporal.name)
        for r in ("Mi juego/a b.exe", "Mi juego/datos/otro.exe", "limpio/c.sh", "bin/marcada", ".wine/drive_c/w.exe", "Mi juego-2/x"):
            p = Path(self.casa, r)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("x")
            p.chmod(0o755)
        os.makedirs(f"{self.casa}/.wine/dosdevices")
        os.symlink("../drive_c", f"{self.casa}/.wine/dosdevices/c:")
        os.symlink(f"{self.casa}/Mi juego", f"{self.casa}/enlace")
        self.exe = f"{self.casa}/Mi juego/a b.exe"
        entorno = {"HOME": self.casa, "PATH": f"{self.casa}/bin:/usr/bin"}
        for p in (mock.patch.dict(os.environ, entorno), mock.patch.object(amenazas, "HISTORIAL", f"{self.casa}/h.json")):
            p.start()
            self.addCleanup(p.stop)
        os.environ.pop("WINEPREFIX", None)

    def marcar(self, **cambios):
        a = {"id": "1", "ruta": self.exe, "firma": "Win.Trojan.X-1", "fecha": 1766685600, "interno": None,
             "ignorada": False, "resuelta": False, "carpeta": None, **cambios}
        Path(amenazas.HISTORIAL).write_text(json.dumps({"amenazas": [3, {}, a]}))

    def test_encuentra_el_archivo_en_cada_forma_de_lanzarlo(self):
        q = shlex.quote
        for linea in (
            q(self.exe), f"wine {q(self.exe)}", "xdg-open '~/Mi juego/a b.exe'", '"$HOME/Mi juego/a b.exe" --x',
            f"xdg-open file://{self.casa}/Mi%20juego/a%20b.exe", f"cd {q(self.casa + '/Mi juego')} && wine './a b.exe'",
            f"pkexec env A=1 sh -c {q('cd ' + q(self.casa + '/Mi juego') + '; wine ' + q('a b.exe'))}",
            f"app --abrir={q(self.exe)}", f"wine {q('Z:' + self.exe.replace('/', chr(92)))}", f"wine {q(self.casa + '/enlace/a b.exe')}",
        ):
            with self.subTest(linea):
                self.assertIn(self.exe, amenazas.archivos_de([linea]))
        self.assertIn(self.exe, amenazas.archivos_de(["--argv", "wine", self.exe]))
        self.assertIn(f"{self.casa}/.wine/drive_c/w.exe", amenazas.archivos_de(["--argv", "wine", "C:\\w.exe"]))
        self.assertIn(f"{self.casa}/bin/marcada", amenazas.archivos_de(["marcada --x"]))

    def test_no_cuenta_carpetas_ni_mostrar_ubicacion_ni_comillas_rotas(self):
        self.assertEqual(amenazas.archivos_de([f"xdg-open {shlex.quote(self.casa + '/Mi juego')}"])[1:], [])
        self.assertEqual(amenazas.archivos_de([f"dolphin --select {shlex.quote(self.exe)}"]), [])
        amenazas.archivos_de(["app 'sin cerrar"])

    def test_archivo_carpeta_ignorada_y_resuelta(self):
        otro, vecino = f"{self.casa}/Mi juego/datos/otro.exe", f"{self.casa}/Mi juego-2/x"
        self.marcar(carpeta={"ruta": f"{self.casa}/Mi juego"})
        v = amenazas.amenazas_vigentes()
        self.assertTrue(amenazas.buscar([otro, self.exe], v)[2])
        self.assertFalse(amenazas.buscar([otro], v)[2])
        self.assertIsNone(amenazas.buscar([vecino], v))
        self.marcar()
        self.assertIsNone(amenazas.buscar([otro], amenazas.amenazas_vigentes()))
        for campo in ("ignorada", "resuelta"):
            self.marcar(**{campo: True})
            self.assertEqual(amenazas.amenazas_vigentes(), [])

    def test_decision(self):
        orden = [shlex.quote(self.exe)]
        with mock.patch.object(amenazas, "preguntar") as preguntar, mock.patch.object(amenazas, "notificar") as notificar:
            self.assertTrue(amenazas.permite_lanzar(orden))  # sin historial
            Path(amenazas.HISTORIAL).write_text("{roto")
            self.assertTrue(amenazas.permite_lanzar(orden))
            self.marcar()
            self.assertTrue(amenazas.permite_lanzar([f"{self.casa}/limpio/c.sh"]))
            preguntar.assert_not_called()
            for respuesta, lanza in ((True, True), (False, False)):
                preguntar.return_value = respuesta
                self.assertEqual(amenazas.permite_lanzar(orden), lanza)
            notificar.assert_not_called()
            preguntar.return_value = None
            self.assertFalse(amenazas.permite_lanzar(orden))
            notificar.assert_called_once()

    def test_respuesta_de_rofi(self):
        """Rofi sale con 1 tanto si cancelas como si no llega a salir: lo separa lo que ha tardado."""
        def rofi(cuerpo):
            Path(self.casa, "bin/rofi").write_text(f"#!/bin/sh\ncat >/dev/null\n{cuerpo}\n")
            Path(self.casa, "bin/rofi").chmod(0o755)
        with mock.patch.dict(os.environ, {"XDG_RUNTIME_DIR": self.casa}), mock.patch("sys.stderr"):
            for cuerpo, esperado in (("echo 1", True), ("echo 0", False), ("/usr/bin/sleep 0.4; exit 1", False),
                                     ("exit 1", None)):
                rofi(cuerpo)
                self.assertIs(amenazas.preguntar("texto"), esperado, cuerpo)
            with mock.patch.dict(os.environ, {"PATH": f"{self.casa}/limpio"}):
                self.assertIsNone(amenazas.preguntar("texto"))

    def test_un_fallo_al_mirar_el_comando_no_impide_lanzar(self):
        self.marcar()
        with mock.patch.object(amenazas, "archivos_de", side_effect=RuntimeError), mock.patch("sys.stderr"):
            self.assertTrue(amenazas.permite_lanzar([self.exe]))

    def test_mensaje_escapa_el_marcado(self):
        self.marcar(firma="Eicar-<b>&", interno="a<i>.exe")
        texto = amenazas.mensaje(self.exe + "<u>&", amenazas.amenazas_vigentes()[0], True)
        self.assertIn("Archivo de prueba (Eicar-&lt;b&gt;&amp;)", texto)
        self.assertIn("&lt;u&gt;&amp;", texto)
        self.assertIn("a&lt;i&gt;.exe", texto)
        self.assertIn("Detectado por ClamAV", texto)  # las de antes de VirusTotal no lo dicen
        self.marcar(antivirus="virustotal")
        self.assertIn("Detectado por VirusTotal", amenazas.mensaje(self.exe, amenazas.amenazas_vigentes()[0], True))

    def test_ruta_que_no_es_utf8(self):
        raro = os.fsencode(self.casa) + b"/r\xff.exe"
        Path(os.fsdecode(raro)).write_text("x")
        self.marcar(ruta="r?.exe", rutaHex=raro.hex())
        caso = amenazas.buscar([os.path.realpath(os.fsdecode(raro))], amenazas.amenazas_vigentes())
        amenazas.mensaje(*caso).encode()


if __name__ == "__main__":
    unittest.main()
