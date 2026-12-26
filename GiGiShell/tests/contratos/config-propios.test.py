"""Los ficheros propios siguen siendo aceptados por el programa que los lee (sass, GTK, shells,
Python, Qt, sudo, systemd). Se comprueban en frío, sin instalarlos ni ejecutarlos."""

import os
import re
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, rompe

SONDA_CSS = """
import Gtk from "gi://Gtk?version=4.0"
const proveedor = new Gtk.CssProvider()
proveedor.connect("parsing-error", (_p, tramo, error) => print(`${tramo.to_string()} ${error.message}`))
proveedor.load_from_path(ARGV[0])
"""


def propios(patron):
    fuera = {"target", "@girs", "__pycache__", "tests", "Wallpapers"}
    return sorted(f for f in RAIZ.glob(patron) if not fuera & set(f.relative_to(RAIZ).parts))


def nombre(fichero):
    return str(fichero.relative_to(RAIZ))


class Estilos(unittest.TestCase):
    def test_sass_compila_y_gtk_acepta_el_resultado(self):
        exigir("sass", "gjs")
        with tempfile.TemporaryDirectory() as tmp:
            css, sonda = Path(tmp, "out.css"), Path(tmp, "sonda.mjs")
            r = correr("sass", "--no-charset", "--no-source-map", str(RAIZ / "ags/estilos/style.scss"), str(css),
                       limite=90)
            self.assertEqual(r.returncode, 0, r.stderr[-800:] + rompe("ags/estilos/ (el shell sin estilos nuevos)"))
            sonda.write_text(SONDA_CSS)
            r = correr("gjs", "-m", str(sonda), str(css),
                       entorno={"DISPLAY": "", "WAYLAND_DISPLAY": "", "LC_ALL": "C.UTF-8"}, limite=60)
            self.assertEqual(r.returncode, 0, r.stderr[-800:])
            errores = r.stdout.strip().splitlines()
            self.assertEqual(errores, [], "este GTK rechaza parte del CSS:\n" + "\n".join(errores[:10])
                             + "\n" + rompe("ags/estilos/*.scss"))


class Interpretes(unittest.TestCase):
    def test_sintaxis_de_bash(self):
        exigir("bash")
        for f in propios("**/*.sh"):
            r = correr("bash", "-n", str(f))
            self.assertEqual(r.returncode, 0, r.stderr + rompe(nombre(f)))

    def test_configuracion_de_las_shells(self):
        repo = RAIZ.parent / ".config"
        casos = [(shell, f) for shell, patron in (("bash", "bash/bashrc"), ("zsh", "zsh/gigishell.zsh*"),
                                                  ("fish", "fish/conf.d/gigishell.fish"))
                 for f in repo.glob(patron)]
        if not casos:
            self.skipTest("sin configuración compartida de shells")
        for shell, f in casos:
            if correr("sh", "-c", f"command -v {shell}").returncode:
                continue
            r = correr(shell, "-n", str(f))
            self.assertEqual(r.returncode, 0, r.stderr + rompe(f".config/{f.relative_to(repo)}"))

    def test_python_compila_sin_avisos_de_sintaxis(self):
        # Un aviso de sintaxis de hoy es un error en la siguiente versión de Python.
        import warnings
        for f in propios("**/*.py"):
            with warnings.catch_warnings():
                warnings.simplefilter("error", SyntaxWarning)
                try:
                    compile(f.read_bytes(), str(f), "exec")
                except SyntaxError as e:
                    self.fail(f"{e}. {rompe(nombre(f))}")

    def test_el_entorno_de_los_gestos_aun_importa(self):
        datos = os.environ.get("XDG_DATA_HOME") or os.path.join(os.environ.get("HOME", ""), ".local/share")
        python = Path(datos, "gigishell/gestos/venv/bin/python")
        if not python.exists():
            self.skipTest("modo gestos no instalado")
        with tempfile.TemporaryDirectory() as tmp:
            r = correr(str(python), "-B", "-c",
                       "import cv2, mediapipe; from mediapipe.tasks.python import vision",
                       entorno={"MPLCONFIGDIR": tmp, "PYTHONDONTWRITEBYTECODE": "1"}, limite=90)
        self.assertEqual(r.returncode, 0, "el venv ya no importa (¿Python nuevo?): "
                         + r.stderr[-300:] + rompe("hypr/scripts/gestos/gestos.py"))

    def test_el_entorno_del_perfil_aun_importa(self):
        datos = os.environ.get("XDG_DATA_HOME") or os.path.join(os.environ.get("HOME", ""), ".local/share")
        python = Path(datos, "gigishell/perfil/venv/bin/python")
        if not python.exists():
            self.skipTest("transición perfil no instalada")
        r = correr(str(python), "-B", "-c", "import cv2, numpy, onnxruntime; from PIL import Image", limite=90)
        self.assertEqual(r.returncode, 0, "el venv ya no importa (¿Python nuevo?): reinstálalo desde "
                         "Ajustes > Wallpapers. " + r.stderr[-300:] + rompe("transicion-fondo/perfil.py"))


class Sistema(unittest.TestCase):
    def test_sudoers(self):
        exigir("visudo")
        for f in propios("system/*/sudoers-*"):
            r = correr("visudo", "-c", "-f", str(f))
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr + rompe(nombre(f)))

    def test_unidades_de_systemd(self):
        exigir("systemd-analyze")
        for f in propios("system/**/*.service"):
            with tempfile.TemporaryDirectory() as tmp:
                copia = Path(tmp, f.name)
                texto = f.read_text().replace("__UID__", "1000")
                copia.write_text(re.sub(r"(?m)^(Exec\w+)=\S+", r"\1=/usr/bin/true", texto))
                r = correr("systemd-analyze", "verify", "--recursive-errors=no", "--man=no", str(copia))
                avisos = [l for l in r.stderr.splitlines() if f.name in l]
                self.assertEqual(avisos, [], "\n".join(avisos) + "\n" + rompe(nombre(f)))

    def test_los_filtros_de_daltonismo_compilan(self):
        exigir("glslangValidator")
        shaders = propios("hypr/shaders/*.frag")
        self.assertGreaterEqual(len(shaders), 3)
        for f in shaders:
            r = correr("glslangValidator", "-S", "frag", str(f))
            self.assertEqual(r.returncode, 0, r.stdout[-600:] + rompe(nombre(f)))

    def test_tema_de_la_pantalla_de_login(self):
        linter = "/usr/lib/qt6/bin/qmllint"
        if not os.path.exists(linter) or correr("sh", "-c", "command -v sddm-greeter-qt6").returncode:
            self.skipTest("sin SDDM de Qt 6 o sin qmllint")
        qml = [str(f) for f in propios("system/sddm/tema/**/*.qml")]
        r = correr(linter, *qml, limite=60)
        texto = r.stdout + r.stderr
        graves = [l for l in texto.splitlines() if re.search(r"\[(syntax|import)\]$", l)]
        self.assertTrue(r.returncode == 0 and not graves,
                        "\n".join(graves or texto.splitlines()[-8:]) + "\n"
                        + rompe("system/sddm/tema/ (pantalla de login)"))


if __name__ == "__main__":
    unittest.main()
