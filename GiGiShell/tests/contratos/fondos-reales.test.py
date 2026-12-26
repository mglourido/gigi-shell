"""Tus fondos y tu configuración, pasados por el código real con las herramientas de ahora.

La biblioteca (`Wallpapers/` y la carpeta de vídeos) y los JSON de `~/.config/gigishell/` solo se
LEEN; todo lo que se escribe va a un HOME temporal y `awww` es de mentira (no cambia el fondo). Un
rojo aquí es un fondo que no se vería, una referencia rota o una herramienta que ya no lo entiende."""

import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from comun import RAIZ, correr, exigir, exigir_sesion, rompe

sys.dont_write_bytecode = True
sys.path.insert(0, str(RAIZ / "hypr/scripts/lib"))
import formatos_fondo as ff      # noqa: E402
import seleccion_fondos as sf    # noqa: E402

FONDOS = RAIZ / "Wallpapers"
CONFIG = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "gigishell"
FIRMAS = {".jpg": (b"\xff\xd8\xff",), ".jpeg": (b"\xff\xd8\xff",), ".png": (b"\x89PNG\r\n\x1a\n",),
          ".webp": (b"RIFF",)}


def imagenes():
    return sorted(ff.listar(str(FONDOS), ff.EXT_IMAGEN))


def videos():
    return sorted(ff.listar(str(FONDOS), ff.EXT_VIDEO) | ff.listar(ff.dir_fondos_video(), ff.EXT_VIDEO))


def cabecera(ruta):
    with open(ruta, "rb") as f:
        return f.read(12)


def config(nombre):
    ruta = CONFIG / nombre
    if not ruta.exists():
        raise unittest.SkipTest(f"sin {nombre}")
    try:
        datos = json.loads(ruta.read_text())
    except ValueError as e:
        raise AssertionError(f"~/.config/gigishell/{nombre} no es JSON válido: {e}") from None
    return datos


def corto(ruta):
    return "/".join(Path(ruta).parts[-2:])


class Biblioteca(unittest.TestCase):
    def setUp(self):
        if not imagenes():
            self.skipTest("sin fondos en Wallpapers/")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.entorno = {**os.environ, "HOME": tmp.name, "XDG_CACHE_HOME": f"{tmp.name}/cache",
                        "XDG_CONFIG_HOME": f"{tmp.name}/config"}

    def test_cada_imagen_es_lo_que_dice_su_extension(self):
        # El binario de las transiciones elige el decodificador por la extensión; awww, por el contenido.
        mal = [corto(r) for r in imagenes()
               if not cabecera(r).startswith(FIRMAS.get(Path(r).suffix.lower(), (b"",)))]
        self.assertEqual(mal, [], "renómbralas: " + rompe("transicion-fondo/src/imagenes.rs"))

    def test_cada_imagen_se_abre_entera(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("falta Pillow")

        Image.MAX_IMAGE_PIXELS = None

        def abrir(ruta):
            try:
                with Image.open(ruta) as im:
                    im.draft("RGB", (64, 64))
                    im.load()
            except Exception as e:      # truncada, formato que Pillow ya no lee…
                return f"{corto(ruta)}: {e}"

        with ThreadPoolExecutor(4) as hilos:
            self.assertEqual([m for m in hilos.map(abrir, imagenes()) if m], [], "imágenes dañadas")

    def test_de_cada_imagen_sale_un_acento_o_la_respuesta_de_que_no_tiene(self):
        try:
            import PIL  # noqa: F401
        except ImportError:
            self.skipTest("falta Pillow")

        def extraer(ruta):
            r = subprocess.run([sys.executable, "-B", str(RAIZ / "ags/scripts/acento-fondo.py"), ruta],
                               capture_output=True, text=True, env=self.entorno, timeout=60)
            if r.returncode == 0 and len(json.loads(r.stdout)["acentos"]) == 3:
                return None
            if r.returncode == 1 and r.stderr.strip().endswith("sin-acento"):
                return None
            return f"{corto(ruta)}: rc {r.returncode} {r.stderr.strip()[-200:]}"

        with ThreadPoolExecutor(os.cpu_count() or 2) as hilos:
            self.assertEqual([m for m in hilos.map(extraer, imagenes()) if m], [],
                             rompe("ags/scripts/acento-fondo.py"))

    def test_cada_video_da_sus_fotogramas(self):
        exigir("ffmpeg", "ffprobe")
        if not videos():
            self.skipTest("sin fondos de vídeo")
        mal = []
        for ruta in videos():
            r = subprocess.run([sys.executable, "-B", str(RAIZ / "hypr/scripts/preparar-fondo.py"), ruta],
                               capture_output=True, text=True, env=self.entorno, timeout=120)
            if r.returncode or not Path(json.loads(r.stdout)["primer"]).is_file():
                mal.append(f"{corto(ruta)}: {r.stderr.strip()[-200:]}")
        self.assertEqual(mal, [], "no se podrían poner: " + rompe("hypr/scripts/lib/preparacion_fondo.py"))


class Binario(unittest.TestCase):
    def test_la_transicion_instalada_aun_puede_dibujar_en_esta_sesion(self):
        # `--comprobar` conecta con el compositor y crea el contexto EGL sin crear ninguna superficie:
        # caza un cambio de Mesa o de Hyprland, o un binario enlazado a librerías que ya no están.
        exigir_sesion()
        binario = Path.home() / ".local/bin/gigishell-transicion-fondo"
        if not binario.exists():
            raise unittest.SkipTest("sin compilar")
        r = correr(str(binario), "--comprobar", limite=20)
        self.assertEqual(r.returncode, 0, f"{r.stderr.strip()[-300:]}\n" + rompe("transicion-fondo/src/gl.rs",
                                                                              "transicion-fondo/src/wayland.rs"))


class TuConfiguracion(unittest.TestCase):
    def test_todo_lo_que_nombra_wallpapers_json_existe(self):
        cfg = config("wallpapers.json")
        nombradas = set(cfg.get("fondos", {})) | sf.rutas_de_grupos(cfg)
        self.assertEqual(sorted(corto(r) for r in nombradas if not os.path.isfile(r)), [],
                         "fondos borrados o movidos a mano: quítalos o vuelve a elegirlos en Orion > Temas")
        ids = {f.get("id") for f in cfg.get("franjas", [])}
        usadas = {i for d in cfg.get("fondos", {}).values() for i in d.get("franjas", [])}
        self.assertEqual(sorted(usadas - ids), [], "franjas que ya no existen")
        for f in cfg.get("franjas", []) + [t for g in cfg.get("grupos", []) for t in g.get("tramos", [])]:
            self.assertIsNotNone(sf.a_minutos(f.get("start")), f"hora ilegible: {f.get('start')!r}")

    def test_a_cualquier_hora_del_dia_hay_algo_que_poner(self):
        cfg = config("wallpapers.json")
        disco = set(imagenes()) | set(videos())
        if not disco:
            self.skipTest("sin fondos")
        azar = random.Random(1)
        for minuto in range(0, sf.MINUTOS_DIA):
            eleccion = sf.elegir(cfg, minuto, disco, azar)
            self.assertTrue(eleccion and eleccion[1] in disco, f"a las {minuto // 60:02}:{minuto % 60:02}")
            apto = [r for _, rutas in sf.candidatos(cfg, minuto, disco) for r in rutas]
            self.assertTrue(apto, f"a las {minuto // 60:02}:{minuto % 60:02} las franjas lo descartan todo "
                                  "y el sorteo ignora los filtros")

    def test_wallpaper_sh_con_tu_configuracion_y_awww_acepta_lo_que_le_pide(self):
        exigir("jq", "awww")
        if not imagenes():
            self.skipTest("sin fondos en Wallpapers/")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        t = Path(tmp.name)
        cfg = t / "casa/.config/gigishell"
        for d in (cfg, t / "run", t / "falsos"):
            d.mkdir(parents=True)
        for nombre in ("wallpapers.json", "wallpaper.json", "preferences.json"):
            if (CONFIG / nombre).exists():
                shutil.copy(CONFIG / nombre, cfg / nombre)
        # El arranque no tiene que esperar a ninguna pantalla aquí.
        prefs = json.loads((cfg / "preferences.json").read_text()) if (cfg / "preferences.json").exists() else {}
        (cfg / "preferences.json").write_text(json.dumps(
            {**prefs, "medirEsperaArranque": False, "esperaArranqueFondo": 0}, indent=2))
        registro = t / "awww.log"
        for nombre, cuerpo in (("awww", f"""printf '%s\\0' "$@" >> '{registro}'; printf '\\n' >> '{registro}'
[[ $1 == query ]] && echo ': eDP-1: 1920x1080, scale: 1'
:"""), ("mpvpaper", ":"), ("pkill", ":"), ("notify-send", ":")):
            (t / "falsos" / nombre).write_text("#!/usr/bin/env bash\n" + cuerpo + "\n")
            (t / "falsos" / nombre).chmod(0o755)
        # Tu config nombra rutas absolutas: el selector tiene que mirar la carpeta real, no `~` de la prueba.
        entorno = {"HOME": str(t / "casa"), "XDG_RUNTIME_DIR": str(t / "run"), "LC_ALL": "C.UTF-8",
                   "GIGISHELL_WALLPAPER_DIR": str(FONDOS),
                   "PATH": f"{t / 'falsos'}:{os.environ['PATH']}"}

        def wallpaper(*args):
            r = subprocess.run(["bash", str(RAIZ / "hypr/scripts/wallpaper.sh"), *args], env=entorno,
                               capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL)
            self.assertEqual(r.returncode, 0, f"{args}: {r.stderr}")
            return json.loads((cfg / "wallpaper.json").read_text())

        disco = set(imagenes()) | set(videos())
        for args in (("--random",), ("",), ("--auto",), ("--refrescar",), (imagenes()[0],)):
            self.assertIn(wallpaper(*args).get("current"), disco, args)
        datos = json.loads((cfg / "wallpapers.json").read_text()) if (cfg / "wallpapers.json").exists() else {}
        for grupo in datos.get("grupos", []):
            estado = wallpaper("--grupo", grupo["id"])
            variantes = sf.tramo_actual(grupo, sf.a_minutos("12:00"), disco)
            if any(t_.get("paths") for t_ in grupo.get("tramos", [])) and estado["currentGroup"] == grupo["id"]:
                self.assertIn(estado["current"], disco, f"grupo {grupo.get('nombre')}: {variantes}")

        # Cada orden tal cual salió, contra el awww instalado y sin demonio: si sus argumentos ya no
        # valen sale con 2 (y el fondo dejaría de cambiar sin un solo aviso).
        ordenes = [linea.split("\0")[:-1] for linea in registro.read_text().split("\n") if linea]
        formas = {tuple(o) for o in ordenes if o and o[0] == "img"}
        self.assertTrue(formas)
        aislado = {"HOME": str(t / "casa"), "XDG_RUNTIME_DIR": str(t / "run"),
                   "XDG_CACHE_HOME": str(t / "run"), "WAYLAND_DISPLAY": "no-hay", "PATH": os.environ["PATH"]}
        for orden in sorted(formas):
            r = subprocess.run([shutil.which("awww", path=os.environ["PATH"]), *orden], env=aislado,
                               capture_output=True, text=True, timeout=30)
            self.assertNotEqual(r.returncode, 2, f"awww ya no entiende {list(orden[2:])}: {r.stderr.strip()[:300]}\n"
                                + rompe("hypr/scripts/wallpaper.sh", "transicion-fondo/src/awww.rs"))


if __name__ == "__main__":
    unittest.main()
