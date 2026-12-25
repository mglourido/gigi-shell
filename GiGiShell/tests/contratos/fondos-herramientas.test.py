"""Las herramientas de fondos, capturas, portapapeles y menús aún aceptan lo que el shell les pide.

Todo con ficheros y bases temporales: no cambia el fondo, no captura la pantalla y no lee ni borra el
portapapeles real."""

import re
import sys
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe, salida


def ayuda(*orden):
    r = correr(*orden)
    return r.stdout + r.stderr


class Fondos(unittest.TestCase):
    def test_opciones_de_awww(self):
        exigir("awww")
        ficheros = ("hypr/scripts/wallpaper.sh", "transicion-fondo/src/awww.rs")
        texto = ayuda("awww", "img", "--help")
        for opcion in ("--transition-type", "--transition-duration", "--transition-fps", "--transition-step",
                       "none", "fade"):
            self.assertIn(opcion, texto, rompe(*ficheros))
        for orden in ("query", "clear-cache", "img"):
            self.assertIn(orden, ayuda("awww", "--help"), rompe(*ficheros, "hypr/gigishell/autostart.lua"))

    def test_el_filtro_de_ajustes_en_el_ffmpeg_instalado(self):
        exigir("ffmpeg")
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(RAIZ / "hypr/scripts/lib"))
        import ajustes_fondo
        filtro = ajustes_fondo.filtro_imagen({"brillo": 20, "contraste": 10, "saturacion": -10, "gamma": 1.2,
                                              "tono": 30, "temperatura": 40, "desenfoque": 4})
        r = correr("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:size=64x36", "-frames:v", "1",
                   "-vf", filtro + ",fps=fps=30", "-f", "null", "-")
        self.assertEqual(r.returncode, 0,
                         f"{r.stderr[-400:]}\n{rompe('hypr/scripts/lib/ajustes_fondo.py', 'hypr/scripts/wallpaper.sh')}")

    def test_opciones_de_mpv_y_mpvpaper(self):
        exigir("mpv", "mpvpaper")
        ficheros = ("hypr/scripts/wallpaper.sh", "hypr/scripts/lib/ajustes_fondo.py")
        opciones = ayuda("mpv", "--no-config", "--list-options")
        for opcion in ("speed", "volume", "aid", "vf", "hwdec", "panscan", "input-ipc-server", "loop"):
            self.assertRegex(opciones, rf"(?m)^\s*--{opcion}\b", f"mpv ya no tiene --{opcion}. {rompe(*ficheros)}")
        texto = ayuda("mpvpaper", "--help")
        for opcion in ("--auto-pause", "--auto-mode", "--mpv-options"):  # -p, -a y -o
            self.assertIn(opcion, texto, rompe(*ficheros))

    def test_imagemagick_saca_los_pixeles_que_se_esperan(self):
        exigir("magick")
        with tempfile.TemporaryDirectory() as tmp:
            muestra, fuente = Path(tmp, "muestra.rgb"), Path(tmp, "a.png")
            salida("magick", "-size", "64x36", "xc:#204060", str(fuente), rompera=("hypr/scripts/fondo-bloqueo.py",))
            salida("magick", f"{fuente}[0]", "-sample", "32x32!", "-depth", "8", f"rgb:{muestra}",
                   rompera=("hypr/scripts/fondo-bloqueo.py",))
            self.assertEqual(muestra.stat().st_size, 32 * 32 * 3, rompe("hypr/scripts/fondo-bloqueo.py"))
            mini = Path(tmp, "mini.png")
            salida("magick", "-limit", "memory", "128MiB", "-limit", "map", "0", "-limit", "disk", "0",
                   str(fuente), "-auto-orient", "-thumbnail", "32x32>", "-strip", f"png:{mini}",
                   rompera=("hypr/scripts/miniatura-portapapeles.sh",))


class Portapapeles(unittest.TestCase):
    def test_cliphist_en_una_base_temporal(self):
        exigir("cliphist")
        ficheros = ("hypr/scripts/clipboard-history.sh", "hypr/scripts/miniatura-portapapeles.sh")
        with tempfile.TemporaryDirectory() as tmp:
            entorno = {"HOME": tmp, "XDG_CACHE_HOME": tmp, "XDG_CONFIG_HOME": tmp,
                       "CLIPHIST_DB_PATH": str(Path(tmp, "db")), "CLIPHIST_CONFIG_PATH": str(Path(tmp, "config"))}

            def cliphist(*args, entrada=None):
                r = correr("cliphist", *args, entrada=entrada, entorno=entorno)
                self.assertEqual(r.returncode, 0, f"cliphist {' '.join(args)}: {r.stderr}. {rompe(*ficheros)}")
                return r.stdout

            cliphist("store", "-max-items", "10", entrada="texto inventado")
            fila = cliphist("list").splitlines()[0]
            self.assertRegex(fila, r"^\d+\ttexto inventado$", "cambió el formato de `list`. " + rompe(*ficheros))
            identificador = fila.split("\t")[0]
            self.assertEqual(cliphist("decode", entrada=f"{identificador}\t\n"), "texto inventado", rompe(*ficheros))
            cliphist("wipe")
            self.assertEqual(cliphist("list").strip(), "", rompe(*ficheros))

    def test_wl_clipboard(self):
        exigir("wl-paste")
        self.assertIn("--watch", ayuda("wl-paste", "--help"), rompe("hypr/scripts/clipboard-history.sh"))


class Capturas(unittest.TestCase):
    def test_opciones_de_captura_y_grabacion(self):
        casos = {
            "slurp": (["-h"], ["-r", "-f"], "hypr/scripts/grabar-pantalla.sh"),
            "wf-recorder": (["--help"], ["--geometry", "--output", "-f ", "--audio", "--codec", "--device"],
                            "hypr/scripts/grabar-pantalla.sh"),
            "hyprshot": (["--help"], ["--silent", "--mode", "--output-folder", "--filename"],
                         "hypr/scripts/captura-pantalla.sh"),
        }
        probados = 0
        for programa, (args, opciones, fichero) in casos.items():
            if correr("sh", "-c", f"command -v {programa}").returncode:
                continue
            probados += 1
            texto = ayuda(programa, *args)
            for opcion in opciones:
                self.assertIn(opcion, texto, f"{programa} ya no tiene {opcion}. {rompe(fichero)}")
        if not probados:
            self.skipTest("sin herramientas de captura")


class Rofi(unittest.TestCase):
    def test_los_temas_propios_se_leen_sin_avisos(self):
        exigir("rofi")
        with tempfile.TemporaryDirectory() as tmp:
            entorno = {"HOME": tmp, "XDG_CONFIG_HOME": tmp, "XDG_CACHE_HOME": tmp, "XDG_RUNTIME_DIR": tmp,
                       "DISPLAY": "", "WAYLAND_DISPLAY": "", "LC_ALL": "C.UTF-8"}
            for tema in sorted((RAIZ / "rofi").glob("*.rasi")):
                r = correr("rofi", "-no-config", "-theme", str(tema), "-dump-theme", entorno=entorno)
                nombre = str(tema.relative_to(RAIZ))
                self.assertEqual(r.returncode, 0, r.stderr + rompe(nombre))
                self.assertNotIn("Failed to parse", r.stderr, r.stderr[-600:] + rompe(nombre))
        with open("/usr/bin/rofi", "rb") as binario:
            self.assertIn(b"preview-cmd", binario.read(),
                          "rofi ya no tiene -preview-cmd. " + rompe("hypr/scripts/clipboard-history.sh"))


if __name__ == "__main__":
    unittest.main()
