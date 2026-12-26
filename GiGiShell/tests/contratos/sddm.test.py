#!/usr/bin/env python3
"""La pantalla de login. El saludador de SDDM instalado carga el tema de verdad (en modo de pruebas,
sin pantalla, sin GPU y con un HOME vacío) y la configuración que se aplicará en el próximo arranque
nombra cosas que existen. Un fallo aquí no se ve hasta reiniciar: tema de fábrica o pantalla negra."""

import configparser
import filecmp
import glob
import os
import pwd
import re
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, rompe

TEMA = RAIZ / "system/sddm/tema"
INSTALADO = Path("/usr/share/sddm/themes/gigishell")
QML = ("/usr/lib/qt6/qml", "/usr/lib/qt/qml", "/usr/lib64/qt6/qml")
SESIONES = ("/usr/local/share/wayland-sessions", "/usr/share/wayland-sessions", "/usr/share/xsessions")


def cargar(tema, carpeta, plazo=25):
    """El registro del saludador desde que arranca hasta que el fondo se reproduce o se rinde."""
    registro = Path(carpeta, "registro")
    entorno = {"PATH": "/usr/bin", "HOME": carpeta, "XDG_RUNTIME_DIR": carpeta, "LANG": "C.UTF-8",
               "QT_QPA_PLATFORM": "offscreen", "QT_FORCE_STDERR_LOGGING": "1",
               # Nada de GPU: no se despierta la dedicada.
               "QT_QUICK_BACKEND": "software", "QT_FFMPEG_DECODING_HW_DEVICE_TYPES": ",",
               "VK_DRIVER_FILES": "/dev/null", "VK_ICD_FILENAMES": "/dev/null"}
    with registro.open("wb") as salida:
        proceso = subprocess.Popen(["sddm-greeter-qt6", "--test-mode", "--theme", str(tema)],
                                   env=entorno, stdout=salida, stderr=salida, stdin=subprocess.DEVNULL)
        try:
            fin = time.monotonic() + plazo
            while time.monotonic() < fin and proceso.poll() is None:
                texto = registro.read_text(errors="replace")
                if "Video started" in texto or "Fallback to embedded theme" in texto:
                    time.sleep(1)   # lo que tarden en salir los errores de las imágenes
                    break
                time.sleep(0.2)
        finally:
            proceso.terminate()
            try:
                proceso.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proceso.kill()
                proceso.wait()
    return registro.read_text(errors="replace")


class Tema(unittest.TestCase):
    def test_el_saludador_instalado_carga_el_tema_entero(self):
        exigir("sddm-greeter-qt6")
        with tempfile.TemporaryDirectory() as tmp:
            texto = cargar(TEMA, tmp)
        malas = [l for l in texto.splitlines()
                 if "Fallback to embedded theme" in l or "Cannot open" in l or "Could not open media" in l
                 or re.match(r"(file|qrc):\S*:\d+(:\d+)?: ", l)]
        self.assertEqual(malas, [], "\n" + rompe("system/sddm/tema/ (pantalla de login)"))
        self.assertIn("Main.qml", texto, "el saludador no llegó a cargar el tema:\n" + texto[-600:])
        self.assertIn("Video started", texto,
                      "el fondo animado no se reproduce (¿falta qt6-multimedia-ffmpeg?): se vería la "
                      "imagen fija. " + rompe("system/sddm/tema/Backgrounds"))

    def test_lo_que_nombra_el_tema_viene_con_el(self):
        exigir("fc-scan")
        metadatos = dict(re.findall(r"^(\w+)=(.*)$", (TEMA / "metadata.desktop").read_text(), re.M))
        ajustes = {k: v.strip().strip('"') for k, v in
                   re.findall(r"^(\w+)=(.*)$", (TEMA / "theme.conf").read_text(), re.M)}
        for fichero in (metadatos["MainScript"], metadatos["ConfigFile"], metadatos["Screenshot"],
                        ajustes["Background"], ajustes["BackgroundPlaceholder"]):
            with self.subTest(fichero):
                self.assertTrue((TEMA / fichero).is_file(), "el tema lo nombra y no está")
        familias = correr("fc-scan", "--format", "%{family}\n", *glob.glob(f"{TEMA}/Fonts/*")).stdout
        self.assertIn(ajustes["Font"], re.split(r"[,\n]", familias),
                      "el tema pide una fuente que no trae: Qt la sustituye sin avisar")

    def test_la_copia_instalada_es_la_del_repo(self):
        if not INSTALADO.is_dir():
            self.skipTest("tema no instalado")
        ficheros = [f.relative_to(TEMA) for f in TEMA.rglob("*") if f.is_file()]
        distintos = [str(f) for f in ficheros
                     if not (INSTALADO / f).is_file() or not filecmp.cmp(TEMA / f, INSTALADO / f, shallow=False)]
        self.assertEqual(distintos, [], f"{INSTALADO} no es system/sddm/tema: bash {RAIZ}/install.sh --sin-paquetes")


def efectiva():
    """La configuración que leerá SDDM: conf.d en orden alfabético y /etc/sddm.conf por encima."""
    ficheros = sorted(glob.glob("/usr/lib/sddm/sddm.conf.d/*.conf")) + sorted(glob.glob("/etc/sddm.conf.d/*"))
    ficheros += ["/etc/sddm.conf"]
    total = {}
    for f in ficheros:
        ini = configparser.ConfigParser(strict=False, interpolation=None, allow_no_value=True)
        ini.optionxform = str
        try:
            ini.read_string(Path(f).read_text())
        except OSError:
            continue
        for seccion in ini.sections():
            total.setdefault(seccion, {}).update({k: (v or "").strip() for k, v in ini.items(seccion)})
    return total


class Arranque(unittest.TestCase):
    """Lo que se aplicará en el próximo arranque, tras paquetes actualizados o quitados."""

    def setUp(self):
        if not os.path.exists("/etc/sddm.conf.d/zz-gigishell.conf"):
            self.skipTest("SDDM sin configurar por GiGiShell")
        self.conf = efectiva()

    def valor(self, seccion, clave):
        return self.conf.get(seccion, {}).get(clave, "")

    def test_el_tema_elegido_existe(self):
        tema = self.valor("Theme", "Current")
        if tema:
            self.assertTrue(Path("/usr/share/sddm/themes", tema, "metadata.desktop").is_file(),
                            f"Current={tema} no está: saldrá el tema de fábrica")

    def test_la_fuente_del_tema_esta_instalada(self):
        exigir("fc-list")
        if self.valor("Theme", "Current") != "gigishell":
            self.skipTest("otro tema")
        fuente = re.search(r'^Font="?([^"\n]+)"?', (TEMA / "theme.conf").read_text(), re.M).group(1)
        sistema = correr("fc-list", "--format", "%{file}\n", f":family={fuente}").stdout.split("\n")
        self.assertTrue([f for f in sistema if f.startswith("/usr/")],
                        f"{fuente} no está instalada para todo el sistema: el usuario sddm no la ve")

    def test_el_teclado_en_pantalla_que_se_fija_esta_instalado(self):
        if self.valor("General", "InputMethod") != "qtvirtualkeyboard":
            self.skipTest("sin teclado en pantalla fijado")
        self.assertTrue(any(os.path.isdir(f"{q}/QtQuick/VirtualKeyboard") for q in QML),
                        "InputMethod=qtvirtualkeyboard sin qt6-virtualkeyboard: el saludador no arranca "
                        "y el equipo se queda en negro")

    def test_el_inicio_automatico_apunta_a_algo_que_existe(self):
        usuario = self.valor("Autologin", "User")
        if not usuario:
            self.skipTest("sin inicio automático")
        sesion = self.valor("Autologin", "Session")
        self.assertTrue(any(os.path.isfile(os.path.join(d, sesion if sesion.endswith(".desktop")
                                                        else sesion + ".desktop")) for d in SESIONES),
                        f"Session={sesion!r} no existe: SDDM ignora el inicio automático")
        try:
            pwd.getpwnam(usuario)
        except KeyError:
            self.fail("el usuario del inicio automático ya no existe")

    def test_sddm_es_el_gestor_de_sesion_activado(self):
        unidad = os.path.realpath("/etc/systemd/system/display-manager.service")
        self.assertTrue(os.path.isfile(unidad),
                        "ningún gestor de sesión activado: el equipo arrancará en una consola")


if __name__ == "__main__":
    unittest.main()
