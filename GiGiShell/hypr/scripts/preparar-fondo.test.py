"""Pruebas de los fondos de vídeo: formatos, carpeta de vídeos y fotogramas preparados."""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).with_name("lib")))

import formatos_fondo as ff        # noqa: E402
import preparacion_fondo as pf     # noqa: E402

HAY_FFMPEG = shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


class PruebasFormatos(unittest.TestCase):
    def test_extensiones_sin_distinguir_mayusculas(self):
        self.assertTrue(ff.es_video("/a/b.MP4"))
        self.assertTrue(ff.es_video("/a/b.gif"))
        self.assertFalse(ff.es_video("/a/b.png"))
        self.assertTrue(ff.es_fondo("/a/b.JPG"))
        self.assertFalse(ff.es_fondo("/a/project.json"))

    def test_listar_solo_primer_nivel_y_ficheros(self):
        with tempfile.TemporaryDirectory() as d:
            for nombre in ("a.mp4", "b.txt", "c.webm"):
                Path(d, nombre).touch()
            os.makedirs(Path(d, "proyecto"))
            Path(d, "proyecto", "preview.gif").touch()
            os.makedirs(Path(d, "carpeta.mp4"))
            self.assertEqual(ff.listar(d, ff.EXT_VIDEO), {f"{d}/a.mp4", f"{d}/c.webm"})

    def test_listar_carpeta_ausente_es_vacio(self):
        self.assertEqual(ff.listar("/no/existe", ff.EXT_VIDEO), set())

    def test_carpeta_de_videos_de_xdg(self):
        with tempfile.NamedTemporaryFile("w", suffix=".dirs", delete=False) as f:
            f.write('# comentario\nXDG_VIDEOS_DIR="$HOME/Vídeos"\n')
        try:
            self.assertEqual(ff.dir_videos_xdg(f.name), os.path.join(ff.HOME, "Vídeos"))
        finally:
            os.unlink(f.name)

    def test_carpeta_de_videos_sin_declarar(self):
        self.assertEqual(ff.dir_videos_xdg("/no/existe"), os.path.join(ff.HOME, "Videos"))


class PruebasPreparacion(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cache = patch.object(pf, "CACHE", os.path.join(self.tmp.name, "cache"))
        self.cache.start()

    def tearDown(self):
        self.cache.stop()
        self.tmp.cleanup()

    def test_una_imagen_se_usa_tal_cual_sin_fork(self):
        img = Path(self.tmp.name, "a.png")
        img.write_bytes(b"x")
        with patch.object(pf.subprocess, "run", side_effect=AssertionError("no debe lanzar nada")):
            r = pf.preparar(str(img))
        self.assertEqual(r, {"tipo": "imagen", "mostrar": str(img), "primer": str(img), "muestra": str(img)})

    def test_fichero_ausente_falla(self):
        with self.assertRaises(pf.FalloPreparacion):
            pf.preparar("/no/existe.mp4")

    def test_video_corrupto_falla_sin_dejar_restos(self):
        if not HAY_FFMPEG:
            self.skipTest("sin ffmpeg")
        v = Path(self.tmp.name, "roto.mp4")
        v.write_bytes(b"esto no es un video")
        with self.assertRaises(pf.FalloPreparacion):
            pf.preparar(str(v))
        self.assertEqual([n for n in os.listdir(pf.CACHE) if not n.startswith(".")], [])

    def test_video_saca_primer_fotograma_nativo_y_muestra_reducida(self):
        if not HAY_FFMPEG:
            self.skipTest("sin ffmpeg")
        v = os.path.join(self.tmp.name, "v.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=1920x1080:rate=10:duration=2", "-pix_fmt", "yuv420p", v], check=True)
        r = pf.preparar(v)
        self.assertEqual(r["tipo"], "video")
        self.assertEqual(r["mostrar"], v)
        tam = lambda p: subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", p],
            capture_output=True, text=True, check=True).stdout.strip()
        self.assertEqual(tam(r["primer"]), "1920,1080")
        self.assertEqual(tam(r["muestra"]), f"{pf.LADO_MUESTRA},720")
        # Segunda vez: de caché, sin ffmpeg.
        with patch.object(pf.subprocess, "run", side_effect=AssertionError("debía salir de caché")):
            self.assertEqual(pf.preparar(v), r)

    def test_la_clave_cambia_con_el_fichero(self):
        v = Path(self.tmp.name, "v.mp4")
        v.write_bytes(b"a")
        k1 = pf.clave(str(v))
        v.write_bytes(b"ab")
        self.assertNotEqual(k1, pf.clave(str(v)))

    def test_poda_borra_lo_mas_antiguo_y_respeta_lo_vigente(self):
        os.makedirs(pf.CACHE)
        rutas = []
        for i in range(3):
            p = os.path.join(pf.CACHE, f"{i}.png")
            with open(p, "wb") as f:
                f.write(b"x" * 100)
            os.utime(p, (1000 + i, 1000 + i))
            rutas.append(p)
        with patch.object(pf, "LIMITE_CACHE", 150):
            pf.podar({rutas[0]})
        self.assertEqual(sorted(os.listdir(pf.CACHE)), ["0.png"])


if __name__ == "__main__":
    unittest.main()
