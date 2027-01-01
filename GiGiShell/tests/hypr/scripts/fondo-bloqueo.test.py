"""Pruebas de la cola de fondos del bloqueo."""

import importlib.util
import io
import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch


RUTA = Path(__file__).resolve().parents[3].joinpath("hypr/scripts", "fondo-bloqueo.py")
ESPECIFICACION = importlib.util.spec_from_file_location("fondo_bloqueo", RUTA)
modulo = importlib.util.module_from_spec(ESPECIFICACION)
ESPECIFICACION.loader.exec_module(modulo)


class PruebasColaFondos(unittest.TestCase):
    def test_rutas_del_bloqueo_en_la_cache_xdg(self):
        for xdg, esperada in (("/cache personalizada", "/cache personalizada/gigishell"),
                              ("", "/hogar/.cache/gigishell")):
            with patch.dict(os.environ, {"HOME": "/hogar", "XDG_CACHE_HOME": xdg}):
                rutas = runpy.run_path(str(RUTA))
            for var in ("ESTADO", "ENLACE", "TINTES", "TINTE_CONF"):
                self.assertEqual(rutas[var].parent, Path(esperada), var)

    def test_agota_la_vuelta_sin_repetir_y_evita_repeticion_entre_vueltas(self):
        archivos = ["a.jpg", "b.png", "c.webp"]
        estado = {}
        primera_vuelta = []
        for _ in range(len(archivos)):
            fondo, estado = modulo.elegir_fondo(archivos, estado)
            primera_vuelta.append(fondo)
        self.assertEqual(set(primera_vuelta), set(archivos))

        fondo, estado = modulo.elegir_fondo(archivos, estado)
        self.assertNotEqual(fondo, primera_vuelta[-1])
        segunda_vuelta = [fondo]
        for _ in range(len(archivos) - 1):
            fondo, estado = modulo.elegir_fondo(archivos, estado)
            segunda_vuelta.append(fondo)
        self.assertEqual(set(segunda_vuelta), set(archivos))

    def test_descarta_fondos_eliminados_y_admite_un_solo_fondo(self):
        actual, estado = modulo.elegir_fondo(["a.jpg", "b.png"], {})
        restante = (set(["a.jpg", "b.png"]) - {actual}).pop()
        nuevo, estado = modulo.elegir_fondo([actual], estado)
        self.assertEqual(nuevo, actual)
        self.assertNotIn(restante, estado["pendientes"])

    def test_recargas_simultaneas_comparten_el_mismo_fondo(self):
        with tempfile.TemporaryDirectory() as temporal:
            base = Path(temporal)
            fondos = base / "Wallpapers"
            cache = base / "cache"
            fondos.mkdir()
            for nombre in ("a.jpg", "b.png", "c.webp"):
                (fondos / nombre).touch()
            # Sin Popen falso, `iniciar` lanzaría un análisis real sobre los fondos y la caché del usuario.
            with patch.object(modulo.subprocess, "Popen"), \
                 patch.multiple(modulo, DIRECTORIO=fondos, CACHE=cache,
                                ESTADO=cache / "hyprlock-fondos.json",
                                ENLACE=cache / "hyprlock-fondo",
                                TINTES=cache / "hyprlock-tintes.json",
                                TINTE_CONF=cache / "hyprlock-tinte.conf"):
                with patch.object(sys, "argv", [str(RUTA), "iniciar"]), redirect_stdout(io.StringIO()):
                    modulo.main()
                inicial = json.loads(modulo.ESTADO.read_text())["actual"]
                estado = json.loads(modulo.ESTADO.read_text())
                estado["instante"] = -100
                modulo.ESTADO.write_text(json.dumps(estado))
                salida = io.StringIO()
                with patch.object(sys, "argv", [str(RUTA), "siguiente"]), redirect_stdout(salida):
                    modulo.main()
                primero = salida.getvalue()
                self.assertNotEqual(primero.strip(), inicial)
                pendientes = json.loads(modulo.ESTADO.read_text())["pendientes"]
                salida = io.StringIO()
                with patch.object(sys, "argv", [str(RUTA), "siguiente"]), redirect_stdout(salida):
                    modulo.main()
                self.assertEqual(salida.getvalue(), primero)
                self.assertEqual(json.loads(modulo.ESTADO.read_text())["pendientes"], pendientes)

                # Un contador monotónico de un arranque previo puede estar por
                # delante del actual; la recarga debe avanzar igualmente.
                estado = json.loads(modulo.ESTADO.read_text())
                estado["instante"] = 10**12
                modulo.ESTADO.write_text(json.dumps(estado))
                salida = io.StringIO()
                with patch.object(sys, "argv", [str(RUTA), "siguiente"]), redirect_stdout(salida):
                    modulo.main()
                self.assertNotEqual(salida.getvalue(), primero)
                ultimo = salida.getvalue().strip()

                # Un bloqueo nuevo conserva los fondos que quedan en la vuelta.
                salida = io.StringIO()
                with patch.object(sys, "argv", [str(RUTA), "iniciar"]), redirect_stdout(salida):
                    modulo.main()
                self.assertNotEqual(salida.getvalue().strip(), ultimo)


class PruebasBloqueo(unittest.TestCase):
    def setUp(self):
        temporal = tempfile.TemporaryDirectory()
        self.addCleanup(temporal.cleanup)
        base = Path(temporal.name)
        self.fondos, cache = base / "Wallpapers", base / "cache"
        self.fondos.mkdir()
        cache.mkdir()
        self.parche = patch.multiple(modulo, DIRECTORIO=self.fondos, CACHE=cache,
                                     ESTADO=cache / "hyprlock-fondos.json", ENLACE=cache / "hyprlock-fondo",
                                     TINTES=cache / "hyprlock-tintes.json", TINTE_CONF=cache / "hyprlock-tinte.conf")
        self.parche.start()
        self.addCleanup(self.parche.stop)

    def correr(self, orden):
        salida = io.StringIO()
        with patch.object(sys, "argv", [str(RUTA), orden]), redirect_stdout(salida):
            modulo.main()
        return salida.getvalue().strip()

    def test_hyprlock_recibe_la_copia_corregida_tambien_al_rotar(self):
        """hyprlock carga lo que imprime `reload_cmd`, no lo que apunta el enlace."""
        (self.fondos / "a.png").write_bytes(b"x")
        copia = str(self.fondos.parent / "a-ajustada.png")
        Path(copia).write_bytes(b"y")
        with patch.object(modulo, "con_correccion", return_value=copia):
            modulo.ENLACE.symlink_to(self.fondos / "a.png")
            self.assertEqual(self.correr("siguiente"), copia)   # elige y enlaza
            self.assertEqual(os.readlink(modulo.ENLACE), copia)
            self.assertEqual(self.correr("siguiente"), copia)   # el segundo monitor, mismo fondo

    def test_un_estado_roto_o_una_carpeta_vacia_no_fallan(self):
        self.assertEqual(self.correr("siguiente"), "")
        modulo.ESTADO.write_text("{a medias")
        (self.fondos / "a.png").write_bytes(b"x")
        self.assertEqual(self.correr("siguiente"), str(self.fondos / "a.png"))
        modulo.ESTADO.write_text('{"pendientes": 7}')
        modulo.ENLACE.unlink()
        modulo.ENLACE.symlink_to(self.fondos / "a.png")
        self.assertIn(self.correr("siguiente"), (str(modulo.ENLACE), str(self.fondos / "a.png")))

    @unittest.skipIf(shutil.which("magick") is None, "falta ImageMagick")
    def test_el_tinte_sale_del_tono_del_fondo_y_caduca_con_el_fichero(self):
        """Con `magick` de verdad: salta si cambia la forma de pedirle los píxeles."""
        rojo, gris = str(self.fondos / "rojo [1].png"), str(self.fondos / "gris.png")
        for ruta, color in ((rojo, "#e01010"), (gris, "#808080")):
            subprocess.run(["magick", "-size", "64x36", f"xc:{color}", ruta], check=True, timeout=60)
        with patch.object(modulo.os, "nice"):
            modulo.calcular_tintes()
        tintes = modulo.leer_tintes()
        tono, sat = modulo.tinte_guardado(rojo, tintes)
        self.assertTrue(tono < 0.02 or tono > 0.98, tono)
        self.assertEqual(sat, 0.35)
        self.assertEqual(modulo.tinte_guardado(gris, tintes)[1], 0)
        os.utime(rojo, (1, 1))
        self.assertIsNone(modulo.tinte_guardado(rojo, tintes))
        self.assertIsNone(modulo.tinte_guardado(gris, {gris: "roto"}))


class PruebasContratoHyprlock(unittest.TestCase):
    """hyprlang no avisa: una variable o una ruta que no casen dejan el respaldo en silencio."""

    def test_variables_y_rutas_casan_con_hyprlock_conf(self):
        conf = (RUTA.parents[1] / "hyprlock.conf").read_text()
        with tempfile.TemporaryDirectory() as temporal:
            tinte = Path(temporal, "t.conf")
            with patch.object(modulo, "TINTE_CONF", tinte):
                modulo.escribir_tinte_conf(modulo.TINTE_DEFECTO)
            generado = tinte.read_text()
        variables = re.findall(r"^(\$\w+) = rgba\(\d+, \d+, \d+, [\d.]+\)$", generado, re.M)
        self.assertEqual(len(variables), 3, generado)
        for variable in variables:
            self.assertIn(f"\n{variable} = ", conf)
        self.assertIn("$gigishell_cache = $HOME/.cache\n", conf)
        self.assertIn("# hyprlang if XDG_CACHE_HOME\n$gigishell_cache = $XDG_CACHE_HOME\n", conf)
        for campo, ruta in (("source", modulo.TINTE_CONF), ("path", modulo.ENLACE)):
            relativa = ruta.relative_to(modulo.CACHE.parent)
            self.assertIn(f"{campo} = $gigishell_cache/{relativa}\n", conf)
        self.assertRegex(conf, rf'reload_cmd = "\$\{{GIGISHELL_HYPR_DIR:[^\n]+/scripts/{re.escape(RUTA.name)}" siguiente')


if __name__ == "__main__":
    unittest.main()
