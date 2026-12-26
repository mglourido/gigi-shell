"""perfil.py, la preparación de la transición «perfil»: cada orden que le da Ajustes > Wallpapers.

Todo en un HOME temporal. El modelo de recorte no se ejecuta (pide ~7,5 GB): se sustituye
`onnxruntime` por uno de mentira y el resto (preprocesado, mapas, caché) es el código real, con el
numpy/OpenCV del venv del perfil o los del sistema; sin ellos, esa parte se salta."""

import importlib.util
import io
import json
import os
import pwd
import shutil
import subprocess
import sys
import tempfile
import unittest
import warnings
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
RAIZ = Path(__file__).resolve().parents[2]
SCRIPT = RAIZ / "transicion-fondo/perfil.py"


def con_mapas():
    """Un python que tenga lo que piden los mapas (el venv real, solo para leerlo, o el del sistema)."""
    casa = Path(pwd.getpwuid(os.getuid()).pw_dir)
    for python in (casa / ".local/share/gigishell/perfil/venv/bin/python", Path(sys.executable)):
        if python.exists() and subprocess.run([str(python), "-B", "-c", "import numpy, cv2, PIL"],
                                              capture_output=True).returncode == 0:
            return str(python)
    return None


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.entorno = {"HOME": tmp.name, "XDG_CACHE_HOME": f"{tmp.name}/cache",
                        "XDG_DATA_HOME": f"{tmp.name}/datos", "XDG_CONFIG_HOME": f"{tmp.name}/config",
                        "PATH": os.environ["PATH"]}
        with patch.dict(os.environ, self.entorno):
            spec = importlib.util.spec_from_file_location("perfil_bajo_prueba", SCRIPT)
            self.p = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.p)

    def fondo(self, nombre="fondo.png", contenido=b"datos"):
        ruta = self.dir / nombre
        ruta.write_bytes(contenido)
        return str(ruta)

    def entrada(self, fondo, ok=True, mapas=True):
        """Lo que `preparar` deja en la caché para un fondo."""
        os.makedirs(self.p.CACHE, exist_ok=True)
        base = os.path.join(self.p.CACHE, self.p.clave(fondo))
        Path(base + ".json").write_text(json.dumps({"img": fondo, "ok": ok}))
        if ok and mapas:
            Path(base + "-campo.png").write_bytes(b"c" * 10)
            Path(base + "-linea.png").write_bytes(b"l" * 10)
        return base

    def orden(self, *args):
        """El script como lo llama AGS: proceso, stdout, stderr y código."""
        return subprocess.run([sys.executable, "-B", str(SCRIPT), *args], capture_output=True, text=True,
                              env=self.entorno, timeout=60)

    def estado(self, *fondos):
        r = self.orden("estado", *fondos)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)


class Ordenes(Base):
    def test_estado_de_cada_fondo_y_lo_que_pinta_ajustes(self):
        con, sin, a_medias, nuevo = (self.fondo(n) for n in ("con.png", "sin.png", "medias.png", "nuevo.png"))
        self.entrada(con)
        self.entrada(sin, ok=False)
        self.entrada(a_medias, mapas=False)
        d = self.estado(con, sin, a_medias, nuevo, str(self.dir / "borrado.png"))
        self.assertEqual([f["estado"] for f in d["fondos"]], ["perfil", "contagio", "pendiente", "pendiente"],
                         "un fondo que ya no existe no sale; uno sin sus PNG vuelve a «sin preparar»")
        self.assertEqual([f["ruta"] for f in d["fondos"]], [con, sin, a_medias, nuevo])
        self.assertTrue(all(f["usar"] for f in d["fondos"]))
        self.assertFalse(d["instalado"])
        self.assertEqual((d["limiteBytes"], d["ramNecesaria"]), (self.p.LIMITE_CACHE, self.p.RAM_NECESARIA))
        self.assertGreater(d["cacheBytes"], 0)
        self.assertGreater(d["ramDisponible"], 0, "MemAvailable de /proc/meminfo")

    def test_instalado_solo_con_el_venv_y_el_modelo(self):
        for ruta in (self.p.VENV_PY, self.p.MODELO):
            os.makedirs(os.path.dirname(ruta), exist_ok=True)
            self.assertFalse(self.estado()["instalado"])
            Path(ruta).touch()
        self.assertTrue(self.estado()["instalado"])

    def test_usar_conserva_lo_que_el_usuario_escribio_a_mano(self):
        a, b = self.fondo("a.png"), self.fondo("con espacios ñ.png")
        lista = Path(self.p.SIN_PERFIL)
        lista.parent.mkdir(parents=True)
        lista.write_text("# mío\n/otro/fondo.png\n")
        os.symlink(b, self.dir / "enlace.png")
        for args in (("usar", a, "no"), ("usar", str(self.dir / "enlace.png"), "no"), ("usar", a, "no")):
            self.assertEqual(self.orden(*args).returncode, 0)
        self.assertEqual(lista.read_text(), f"# mío\n/otro/fondo.png\n{b}\n{a}\n",
                         "la ruta real, sin repetir y sin perder comentarios")
        self.assertEqual([f["usar"] for f in self.estado(a, b)["fondos"]], [False, False])
        self.assertEqual(self.orden("usar", a, "si").returncode, 0)
        self.assertEqual([f["usar"] for f in self.estado(a, b)["fondos"]], [True, False])
        self.assertEqual(list(lista.parent.glob("*.tmp")), [], "la escritura es atómica")

    def test_olvidar_borra_solo_ese_fondo(self):
        a, b = self.fondo("a.png"), self.fondo("b.png", b"otra")
        base_a, base_b = self.entrada(a), self.entrada(b)
        self.assertEqual(self.orden("olvidar", a).returncode, 0)
        self.assertEqual([Path(base_a + s).exists() for s in (".json", "-campo.png", "-linea.png")], [False] * 3)
        self.assertTrue(Path(base_b + "-campo.png").exists())

    def test_mover_traslada_mapas_y_exclusion_sin_volver_a_recortar(self):
        vieja = self.fondo("vieja.png")
        base = self.entrada(vieja)
        self.assertEqual(self.orden("usar", vieja, "no").returncode, 0)
        nueva = str(self.dir / "sub" / "nueva.png")
        os.mkdir(self.dir / "sub")
        os.rename(vieja, nueva)
        r = self.orden("mover", vieja, nueva, "/no/existe", "/tampoco")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(Path(base + ".json").exists())
        f = self.estado(nueva)["fondos"][0]
        self.assertEqual((f["estado"], f["usar"]), ("perfil", False))

    def test_vaciar_y_desinstalar(self):
        base = self.entrada(self.fondo())
        os.makedirs(os.path.dirname(self.p.MODELO))
        Path(self.p.MODELO).write_bytes(b"m")
        self.assertEqual(self.orden("vaciar").returncode, 0)
        self.assertFalse(Path(base + ".json").exists())
        self.assertTrue(Path(self.p.MODELO).exists(), "vaciar la caché no desinstala el modelo")
        self.assertEqual(self.orden("desinstalar").returncode, 0)
        self.assertFalse(Path(self.p.DATOS).exists())

    def test_una_orden_mal_formada_sale_con_2_y_no_toca_nada(self):
        a = self.fondo()
        base = self.entrada(a)
        for args in ((), ("preparar",), ("olvidar",), ("mover", a), ("usar", a, "quizá"), ("borrar", a)):
            self.assertEqual(self.orden(*args).returncode, 2, args)
        self.assertTrue(Path(base + ".json").exists())


class Preparar(Base):
    """Los códigos y las marcas de stderr con los que Ajustes corta o sigue la cola."""

    def instalar_falso(self):
        os.makedirs(os.path.dirname(self.p.VENV_PY))
        Path(self.p.VENV_PY).write_text("#!/bin/sh\necho \"$@\"\nexit 7\n")
        os.chmod(self.p.VENV_PY, 0o755)

    def test_sin_modelo_sale_con_3_y_su_marca(self):
        r = self.orden("preparar", self.fondo())
        self.assertEqual((r.returncode, r.stderr.strip()), (3, "perfil:sin-modelo"))

    def test_con_el_venv_instalado_se_le_cede_el_proceso(self):
        self.instalar_falso()
        a = self.fondo()
        r = self.orden("preparar", a)
        self.assertEqual(r.returncode, 7, r.stderr)
        self.assertEqual(r.stdout.split(), [str(SCRIPT), "preparar", a])

    def correr_preparar(self, *fondos, ram=None, mapas=None):
        os.makedirs(os.path.dirname(self.p.MODELO), exist_ok=True)
        Path(self.p.MODELO).touch()
        errores = io.StringIO()
        falsa_pil = type(sys)("PIL")
        falsa_pil.Image = object()
        with patch.object(self.p, "ram_disponible", return_value=ram or self.p.RAM_NECESARIA), \
                patch.object(self.p, "mapas", side_effect=mapas or (lambda *_: None)), \
                patch.dict(sys.modules, {"PIL": sys.modules.get("PIL", falsa_pil)}), \
                warnings.catch_warnings(), redirect_stderr(errores):
            # El cerrojo vive hasta que el proceso acaba: aquí es un aviso, no un fallo.
            warnings.simplefilter("ignore", ResourceWarning)
            return self.p.preparar(list(fondos)), errores.getvalue()

    def test_sin_ram_sale_con_4_sin_cargar_el_modelo(self):
        def no_llamar(*_):
            raise AssertionError("no debe recortar sin RAM")
        rc, err = self.correr_preparar(self.fondo(), ram=self.p.RAM_NECESARIA - 1, mapas=no_llamar)
        self.assertEqual((rc, err.strip()), (4, "perfil:sin-ram"))

    def test_una_imagen_rota_no_para_las_demas_pero_sale_con_1(self):
        rota, buena = self.fondo("rota.png"), self.fondo("buena.png", b"otra")

        def mapas(img, _k):
            if img == rota:
                raise OSError("imagen truncada")

        rc, err = self.correr_preparar(rota, buena, mapas=mapas)
        self.assertEqual(rc, 1, "con 0 Ajustes no se enteraría")
        self.assertIn("imagen truncada", err)
        self.assertEqual([f["estado"] for f in self.estado(rota, buena)["fondos"]], ["pendiente", "contagio"])

    def test_lo_ya_preparado_no_se_repite_y_un_fichero_ausente_se_salta(self):
        a = self.fondo()
        self.entrada(a, ok=False)
        r = self.orden("preparar", self.fondo("b.png", b"x"))
        self.assertEqual(r.returncode, 3, "uno sin preparar sí necesita el modelo")
        self.instalar_falso()
        os.makedirs(os.path.dirname(self.p.MODELO), exist_ok=True)
        with patch.object(self.p, "mapas", side_effect=AssertionError("ya estaba")):
            self.assertEqual(self.p.preparar([a, str(self.dir / "no-esta.png")]), 0)

    def test_la_poda_borra_primero_lo_que_hace_mas_que_no_se_usa(self):
        os.makedirs(self.p.CACHE)
        for i, nombre in enumerate(("vieja", "media", "reciente", "recien-hecha")):
            base = os.path.join(self.p.CACHE, nombre)
            Path(base + "-campo.png").write_bytes(b"x" * 100)
            Path(base + ".json").write_text("{}")
            os.utime(base + ".json", (1000 + i, 1000 + i))
        os.utime(os.path.join(self.p.CACHE, "recien-hecha.json"), (1, 1))
        with patch.object(self.p, "LIMITE_CACHE", 250):
            self.p.podar({os.path.join(self.p.CACHE, "recien-hecha")})
        self.assertEqual(sorted(n for n in os.listdir(self.p.CACHE) if n.endswith(".json")),
                         ["recien-hecha.json", "reciente.json"], "lo de esta tanda no se borra")


class PythonActualizado(Base):
    """Tras pasar de una versión mayor de Python a otra, el venv conserva el enlace al intérprete
    (sigue «existiendo») pero sus paquetes son de la anterior. Con un venv de verdad."""

    def venv_de_otra_version(self):
        venv = os.path.dirname(os.path.dirname(self.p.VENV_PY))
        subprocess.run([sys.executable, "-m", "venv", "--without-pip", venv], check=True)
        lib = Path(venv, "lib")
        actual = next(lib.iterdir())
        self.assertFalse(self.p.venv_roto(), "uno recién creado sirve")
        actual.rename(lib / "python0.0")
        os.makedirs(os.path.dirname(self.p.MODELO), exist_ok=True)
        Path(self.p.MODELO).write_bytes(b"modelo")
        self.assertTrue(os.path.exists(self.p.VENV_PY))
        return venv

    def test_ajustes_lo_da_por_no_instalado_y_preparar_no_lo_usa(self):
        self.venv_de_otra_version()
        self.assertFalse(self.estado()["instalado"], "Ajustes ofrecería desinstalar y nunca preparar")
        r = self.orden("preparar", self.fondo())
        self.assertEqual((r.returncode, r.stderr.strip()), (3, "perfil:sin-modelo"))

    def test_instalar_lo_rehace(self):
        venv = self.venv_de_otra_version()
        ordenes = []

        def falso(orden, check):
            self.assertFalse(os.path.exists(os.path.join(venv, "lib", "python0.0")), "se borra antes")
            ordenes.append(orden)

        with patch("subprocess.run", side_effect=falso), redirect_stdout(io.StringIO()):
            self.assertEqual(self.p.instalar(), 0)
        self.assertEqual(ordenes[0][1:3], ["-m", "venv"])
        self.assertEqual(ordenes[1][:4], [self.p.VENV_PY, "-m", "pip", "install"])


class Instalar(Base):
    def instalar(self, contenido, suma):
        ordenes = []

        def bajar(url, destino):
            self.assertEqual(url, self.p.MODELO_URL)
            Path(destino).write_bytes(contenido)

        with patch("subprocess.run", side_effect=lambda o, check: ordenes.append(o)), \
                patch("urllib.request.urlretrieve", side_effect=bajar), \
                patch.object(self.p, "MODELO_MD5", suma), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            return self.p.instalar(), ordenes

    def test_crea_el_venv_instala_y_baja_el_modelo_una_vez(self):
        import hashlib
        suma = hashlib.md5(b"modelo").hexdigest()
        rc, ordenes = self.instalar(b"modelo", suma)
        self.assertEqual(rc, 0)
        self.assertEqual(ordenes[0][1:3], ["-m", "venv"])
        self.assertEqual(ordenes[1][:4], [self.p.VENV_PY, "-m", "pip", "install"])
        for paquete in ("onnxruntime", "opencv-python-headless", "numpy", "pillow"):
            self.assertIn(paquete, ordenes[1])
        self.assertEqual(Path(self.p.MODELO).read_bytes(), b"modelo")
        with patch("urllib.request.urlretrieve", side_effect=AssertionError("ya está bajado")), \
                patch("subprocess.run"), redirect_stdout(io.StringIO()):
            self.assertEqual(self.p.instalar(), 0)

    def test_una_descarga_corrupta_no_se_queda(self):
        rc, _ = self.instalar(b"a medias", "0" * 32)
        self.assertEqual(rc, 1)
        self.assertEqual(os.listdir(self.p.DATOS), [])


class Recorte(Base):
    """Del fondo a los dos mapas que lee el binario, con el código real de `mascara` y `mapas`."""

    GUION = r"""
import json, sys, types
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, sys.argv[1])
casos = sys.argv[2:]

class Sesion:
    def __init__(self, modelo, opciones, providers): pass
    def get_inputs(self): return [types.SimpleNamespace(name="x")]
    def run(self, _, entradas):
        x = entradas["x"]
        assert x.shape == (1, 3, 1024, 1024) and x.dtype == np.float32, (x.shape, x.dtype)
        # «Personaje»: lo oscuro (tras la normalización de ImageNet, por debajo de 0).
        return [np.where(x[:, :1] < 0, 12.0, -12.0).astype(np.float32)]

sys.modules["onnxruntime"] = types.SimpleNamespace(SessionOptions=types.SimpleNamespace, InferenceSession=Sesion)
import perfil
perfil.ram_disponible = lambda: perfil.RAM_NECESARIA
sys.exit(perfil.preparar(casos))
"""

    def dibujar(self, nombre, caja):
        from_ = self.dir / nombre
        python = con_mapas()
        subprocess.run([python, "-B", "-c", (
            "import sys; from PIL import Image, ImageDraw\n"
            "im = Image.new('RGB', (1600, 900), (230, 230, 240))\n"
            "c = list(map(int, sys.argv[2:6]))\n"
            "ImageDraw.Draw(im).ellipse(c, fill=(20, 10, 10)) if c[2] > c[0] else None\n"
            "im.save(sys.argv[1])"), str(from_), *map(str, caja)], check=True, env=self.entorno)
        return str(from_)

    def test_con_personaje_salen_los_mapas_y_sin_el_solo_la_marca(self):
        python = con_mapas()
        if not python:
            self.skipTest("sin numpy, OpenCV y Pillow (ni venv del perfil)")
        con = self.dibujar("personaje.png", (500, 250, 1100, 800))
        liso = self.dibujar("liso.png", (0, 0, 0, 0))
        poster = self.dibujar("entero.png", (-60, -60, 1660, 960))   # ~90 % de la imagen
        os.makedirs(os.path.dirname(self.p.MODELO))
        Path(self.p.MODELO).touch()
        r = subprocess.run([python, "-B", "-c", self.GUION, str(SCRIPT.parent), con, liso, poster],
                           capture_output=True, text=True, env=self.entorno, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr[-1500:])
        self.assertEqual([f["estado"] for f in self.estado(con, liso, poster)["fondos"]],
                         ["perfil", "contagio", "contagio"],
                         "sin personaje, o si ocupa casi todo, no hay perfil")
        base = os.path.join(self.p.CACHE, self.p.clave(con))
        comprobar = (
            "import sys, numpy as np; from PIL import Image\n"
            "c = np.asarray(Image.open(sys.argv[1] + '-campo.png'), int)\n"
            "l = np.asarray(Image.open(sys.argv[1] + '-linea.png'), int)\n"
            "assert c.shape == l.shape == (720, 1280, 3), (c.shape, l.shape)\n"
            "centro, esquina = (420, 640), (5, 5)\n"
            "assert c[centro][2] < 20 and c[esquina][2] > 235, 'B: distancia con signo'\n"
            "assert c[centro][0] == 0 and c[esquina][0] == 255, 'R: distancia exterior'\n"
            "assert c[centro][1] > 150 and c[esquina][1] == 0, 'G: profundidad'\n"
            "v = l[..., 0][l[..., 0] > 0]\n"
            "assert v.min() < 10 and v.max() > 240 and l[centro][0] == 0, ('R: contorno', v.min(), v.max())\n"
            "q = l[..., 1] * 256 + l[..., 2]\n"
            "assert q[420, 390] < q[420, 200] < q[420, 5], 'G/B: lo lejano llega después'\n"
            "assert np.abs(np.diff(q, axis=1)).max() < 4000, 'G alto y B bajo: una superficie lisa'\n")
        r = subprocess.run([python, "-B", "-c", comprobar, base], capture_output=True, text=True, env=self.entorno)
        self.assertEqual(r.returncode, 0, r.stderr[-800:])

    def test_de_un_video_se_recorta_su_primer_fotograma(self):
        if not shutil.which("ffmpeg"):
            self.skipTest("falta ffmpeg")
        video = str(self.dir / "v.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=red:size=320x180:d=1",
                        "-pix_fmt", "yuv420p", video], check=True)
        with patch.dict(os.environ, self.entorno):
            for nombre in ("preparacion_fondo", "ajustes_fondo", "formatos_fondo"):
                sys.modules.pop(nombre, None)
            primero = self.p.imagen_de(video)
        self.assertTrue(primero.endswith(".png") and primero.startswith(str(self.dir)) and os.path.isfile(primero))
        self.assertEqual(self.p.imagen_de("/f/foto.png"), "/f/foto.png")


if __name__ == "__main__":
    unittest.main()
