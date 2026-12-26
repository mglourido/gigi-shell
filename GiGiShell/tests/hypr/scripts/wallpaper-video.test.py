"""El ciclo entero de un fondo de vídeo con el código real y el mpv, ffmpeg y jq instalados.

Ponerlo, cambiarle la ficha en caliente y salir de él: `wallpaper.sh`, `preparar-fondo.py` y el IPC
de mpv son los de verdad. `mpvpaper` es un mpv sin salida de vídeo (mismo nombre de proceso, mismas
opciones) y `awww` solo apunta lo que se le pide. HOME y XDG_RUNTIME_DIR temporales, sin sesión."""

import json
import os
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
SCRIPTS = RAIZ / "hypr/scripts"
FORMATOS = json.loads((SCRIPTS / "lib/formatos-fondo.json").read_text())
HACEN_FALTA = ("ffmpeg", "ffprobe", "jq", "setsid")
FALTA = [p for p in HACEN_FALTA if not shutil.which(p)]


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True, timeout=60)


def clip(destino, *extra):
    ffmpeg("-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2", *extra, str(destino))


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.t = Path(tmp.name)
        for d in ("casa/.config/gigishell", "run", "falsos", "real"):
            (self.t / d).mkdir(parents=True)
        self.config = self.t / "casa/.config/gigishell"
        self.registro = self.t / "registro"
        self.entorno = {"HOME": str(self.t / "casa"), "XDG_RUNTIME_DIR": str(self.t / "run"),
                        "PATH": f"{self.t / 'falsos'}:{os.environ['PATH']}", "LC_ALL": "C.UTF-8"}
        self.addCleanup(self.cerrar_mpv)

    def falso(self, nombre, cuerpo):
        ruta = self.t / "falsos" / nombre
        ruta.write_text("#!/usr/bin/env bash\n" + cuerpo + "\n")
        ruta.chmod(0o755)

    def cerrar_mpv(self):
        for linea in (self.t / "pids").read_text().split() if (self.t / "pids").exists() else []:
            try:
                if Path(f"/proc/{linea}/comm").read_text().strip() == "mpvpaper":
                    os.kill(int(linea), signal.SIGKILL)
            except OSError:
                pass

    def correr(self, *args, script="wallpaper.sh"):
        r = subprocess.run(["bash", str(SCRIPTS / script), *args], capture_output=True, text=True,
                           env=self.entorno, timeout=90, stdin=subprocess.DEVNULL)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r


@unittest.skipIf(FALTA, f"falta {', '.join(FALTA)}")
class Formatos(Base):
    """Cada extensión que el shell ofrece como fondo se deja preparar con el ffmpeg de ahora."""

    def preparar(self, ruta):
        r = subprocess.run(["python3", "-B", str(SCRIPTS / "preparar-fondo.py"), str(ruta)],
                           capture_output=True, text=True, env=self.entorno, timeout=90)
        self.assertEqual(r.returncode, 0, f"{ruta.name}: {r.stderr[-400:]}")
        return json.loads(r.stdout)

    def medidas(self, ruta):
        return subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                               "stream=width,height", "-of", "csv=p=0", str(ruta)],
                              capture_output=True, text=True, check=True).stdout.strip().rstrip(",")

    def test_cada_extension_de_video_da_primer_fotograma_y_muestra(self):
        for ext in FORMATOS["video"]:
            with self.subTest(ext):
                v = self.t / f"v{ext}"
                clip(v, *([] if ext == ".gif" else ["-pix_fmt", "yuv420p"]))
                d = self.preparar(v)
                self.assertEqual(d["tipo"], "video")
                self.assertEqual((self.medidas(d["primer"]), self.medidas(d["muestra"])), ("320,180", "320,180"))

    def test_cada_extension_de_imagen_admite_la_correccion_de_la_ficha(self):
        fuente = self.t / "a.png"
        ffmpeg("-f", "lavfi", "-i", "testsrc=size=320x180", "-frames:v", "1", str(fuente))
        for ext in FORMATOS["imagen"]:
            with self.subTest(ext):
                img = self.t / f"foto con espacios{ext}"
                ffmpeg("-i", str(fuente), "-frames:v", "1", "-update", "1", str(img))
                (self.config / "wallpapers.json").write_text(json.dumps(
                    {"fondos": {str(img): {"imagen": {"desenfoque": 3, "brillo": 10}}}}))
                d = self.preparar(img)
                self.assertNotEqual(d["mostrar"], str(img))
                self.assertEqual((self.medidas(d["mostrar"]), d["perfil"]), ("320,180", False))


@unittest.skipIf(FALTA or not shutil.which("mpv"), f"falta {', '.join(FALTA) or 'mpv'}")
class CicloDeVideo(Base):
    def setUp(self):
        super().setUp()
        (self.t / "real/mpvpaper").symlink_to(shutil.which("mpv"))
        self.falso("awww", f"""echo "$*" >> '{self.registro}'
[[ $1 == query ]] && echo ': DP-1: 1920x1080, scale: 1'
[[ $1 == img && $2 == *fondo-congelado.png ]] && cp "$2" '{self.t}/congelado.png'
:""")
        # `mpvpaper -p -a FULL -o "<opciones de mpv>" ALL <vídeo>`: las mismas opciones, a mpv.
        self.falso("mpvpaper", f"""echo $$ >> '{self.t}/pids'
while [[ $1 != -o ]]; do shift; done
opciones=()
for o in $2; do opciones+=("--$o"); done
exec '{self.t}/real/mpvpaper' --no-config --vo=null --ao=null "${{opciones[@]}}" "$4" """)
        self.falso("pkill", ":")
        self.video, self.foto = self.t / "clip.mp4", self.t / "foto.png"
        clip(self.video, "-f", "lavfi", "-i", "sine=duration=2", "-pix_fmt", "yuv420p", "-shortest")
        ffmpeg("-f", "lavfi", "-i", "color=c=teal:size=320x180", "-frames:v", "1", str(self.foto))
        (self.config / "preferences.json").write_text('{"transicionFondo": "awww"}')

    def ficha(self, **entrada):
        (self.config / "wallpapers.json").write_text(json.dumps({"fondos": {str(self.video): entrada}}))

    def mpv(self, *orden):
        ruta = self.t / "run/gigishell/mpvpaper.sock"
        for _ in range(100):
            try:
                s = socket.socket(socket.AF_UNIX)
                s.settimeout(5)
                s.connect(str(ruta))
                break
            except OSError:
                s.close()
                time.sleep(0.05)
        else:
            self.fail("mpv no abrió el socket: ¿siguen valiendo las opciones de iniciar_video?")
        with s, s.makefile("rb") as f:
            s.sendall((json.dumps({"command": list(orden)}) + "\n").encode())
            while True:
                linea = f.readline()
                self.assertTrue(linea, "mpv cerró la conexión")
                respuesta = json.loads(linea)
                if "error" in respuesta:
                    return respuesta

    def propiedad(self, nombre):
        return self.mpv("get_property", nombre).get("data")

    def esperar_propiedad(self, nombre, valor):
        for _ in range(100):
            if self.propiedad(nombre) == valor:
                return
            time.sleep(0.05)
        self.assertEqual(self.propiedad(nombre), valor, nombre)

    def filtros(self):
        return json.dumps(self.propiedad("vf"))

    def test_poner_ajustar_en_caliente_y_salir(self):
        self.ficha(video={"velocidad": 1.5, "volumen": 30}, imagen={"brillo": 20})
        self.correr(str(self.video))
        pid = (self.t / "run/gigishell/mpvpaper.pid").read_text().strip()
        for _ in range(100):   # recién lanzado aún es `setsid`
            if Path(f"/proc/{pid}/comm").read_text().strip() == "mpvpaper":
                break
            time.sleep(0.05)
        self.assertEqual(Path(f"/proc/{pid}/comm").read_text().strip(), "mpvpaper", "video_pid no lo reconocería")
        self.esperar_propiedad("speed", 1.5)
        self.assertEqual((self.propiedad("volume"), self.propiedad("panscan")), (30, 1))
        self.assertNotEqual(self.propiedad("aid"), False, "con volumen hay audio")
        self.assertIn("eq=", self.filtros())
        debajo = self.registro.read_text().split()[1]
        self.assertTrue(debajo.endswith(".png") and os.path.isfile(debajo), "awww lleva el primer fotograma")
        self.assertEqual(json.loads((self.config / "wallpaper.json").read_text())["current"], str(self.video))

        # La ficha cambia con el vídeo puesto: mismas propiedades en vivo, sin reiniciar mpv.
        self.ficha(video={"velocidad": 0.5, "fps": 24})
        self.correr("--refrescar")
        self.assertEqual((self.t / "run/gigishell/mpvpaper.pid").read_text().strip(), pid)
        self.assertEqual((self.propiedad("speed"), self.propiedad("aid")), (0.5, False))
        self.assertIn("fps", self.filtros())
        self.assertNotIn("eq=", self.filtros(), "la corrección quitada se quita")
        self.ficha()
        self.correr("--refrescar")
        self.assertEqual((self.propiedad("speed"), self.propiedad("vf")), (1, []), "todo neutro")

        self.registro.write_text("")
        self.correr(str(self.foto))
        lineas = self.registro.read_text().splitlines()
        self.assertEqual(lineas[0], f"img {self.t}/run/gigishell/fondo-congelado.png --transition-type none",
                         "mpv ya no hace la captura por IPC: el vídeo saltaría atrás antes de animar")
        self.assertIn(f"img {self.foto} --transition-type fade", lineas[1])
        self.assertEqual((self.t / "congelado.png").read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
        for _ in range(100):
            if not Path(f"/proc/{pid}").exists():
                break
            time.sleep(0.05)
        self.assertFalse(Path(f"/proc/{pid}").exists(), "mpvpaper seguiría tapando el fondo nuevo")
        self.assertEqual(list((self.t / "run/gigishell").glob("*")), [])


if __name__ == "__main__":
    unittest.main()
