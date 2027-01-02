"""ClamAV, Firejail, cava, ffprobe, kitty y las utilidades de escritorio responden como el shell espera.

Se ejecutan de verdad, pero sobre ficheros temporales: ClamAV con una base de firmas inventada (no
carga la real), la jaula de Firejail sobre un HOME y un runtime falsos, cava leyendo de una tubería
(sin servidor de audio) y las consultas de XDG con su configuración en un temporal."""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe, salida

CLAMAV_LIB = "hypr/scripts/lib/clamav.sh"
CLAMAV = (CLAMAV_LIB, "eventd/src/clamav.rs", "hypr/scripts/scan-file.sh", "hypr/scripts/run-untrusted.sh")


def opciones_de_clamscan():
    """El array CLAMSCAN tal como lo deja la librería."""
    return salida("bash", "-c", 'source "$1"; printf "%s\\n" "${CLAMSCAN[@]}"', "_", str(RAIZ / CLAMAV_LIB)).split()


class Ayuda(unittest.TestCase):
    def ofrece(self, orden, esperadas, *ficheros):
        exigir(orden[0])
        r = correr(*orden)
        for opcion in esperadas:
            self.assertRegex(r.stdout + r.stderr, rf"(?<![\w-]){re.escape(opcion)}(?![\w])",
                             f"`{' '.join(orden)}` ya no ofrece {opcion}. {rompe(*ficheros)}")

    def test_clamdscan_y_freshclam(self):
        self.ofrece(["clamdscan", "--help"], ["--fdpass", "--no-summary", "--multiscan"],
                    "hypr/scripts/scan-file.sh", "eventd/src/motor.rs")
        self.ofrece(["freshclam", "--help"], ["--stdout"], "system/clamav/gigishell-clamav-update.sh")

    def test_curl(self):
        self.ofrece(["curl", "--help", "all"],
                    ["--proto", "--connect-timeout", "--max-time", "--config", "--write-out", "--disable"],
                    "ags/utilidades/curlSecreto.ts", "ags/servicios/seguridad/virustotalCliente.ts", "eventd/src/virustotal.rs")

    def test_cli_de_ags(self):
        self.ofrece(["ags", "--help"], ["run", "request", "toggle", "quit", "bundle", "types"],
                    "hypr/gigishell/keybinds.lua", "hypr/scripts/pedir-ags.sh", "bin/preflight.sh")

    def test_canberra(self):
        self.ofrece(["canberra-gtk-play", "--help"], ["--id", "--file"],
                    "ags/modulos/notificaciones/sonido/decision.ts")

    def test_kitty(self):
        self.ofrece(["kitty", "--help"], ["--class", "--hold"],
                    "ags/servicios/sistema/monitorRecursos.ts",
                    "ags/modulos/orion/data/ejecutables.modelo.ts")

    def test_rofimoji_con_lo_que_pasa_el_selector_de_emojis(self):
        fichero = "hypr/scripts/emoji-picker.sh"
        orden = re.search(r"(?ms)^rofimoji \\\n(.*?)--selector-args=", leer(fichero))
        self.assertIsNotNone(orden, "el test ya no encuentra la llamada a rofimoji: actualízalo")
        usadas = re.findall(r"(--[a-z-]+)(?: ([a-z-]+))?", orden[1])
        self.assertGreater(len(usadas), 6)
        self.ofrece(["rofimoji", "--help"], [o for o, _ in usadas] + ["--selector-args"], fichero)
        ayuda = " ".join(correr("rofimoji", "--help").stdout.split())
        for opcion, valor in usadas:
            if valor and opcion in ("--selector", "--clipboarder", "--typer", "--skin-tone", "--action"):
                self.assertRegex(ayuda, rf"(?<![\w-]){valor}(?![\w-])",
                                 f"rofimoji ya no admite {opcion} {valor}. {rompe(fichero)}")

    def test_flatpak(self):
        self.ofrece(["flatpak", "uninstall", "--help"], ["--unused", "--delete-data", "--noninteractive"],
                    "hypr/scripts/desinstalar-app.sh", "almacenamiento/src/limpiar.rs")


class ClamAV(unittest.TestCase):
    """Con una firma inventada en una base propia (`-d`): el análisis tarda milisegundos."""

    def setUp(self):
        exigir("clamscan", "bash")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        import hashlib
        self.malo = self.escribir("raro: nombre.bin", "muestra inventada de gigishell\n")
        datos = self.malo.read_bytes()
        self.escribir("firmas.hdb", f"{hashlib.md5(datos).hexdigest()}:{len(datos)}:Prueba.Inventada\n")

    def escribir(self, nombre, texto):
        ruta = self.dir / nombre
        ruta.write_text(texto)
        return ruta

    def analizar(self, fichero, *sustituciones):
        """(salida, código, veredicto) con las mismas opciones y la misma lectura que los scripts."""
        orden = opciones_de_clamscan()
        for opcion, valor in sustituciones:
            orden = [f"{opcion}={valor}" if o.startswith(opcion + "=") else o for o in orden]
        r = correr(*orden, "-d", str(self.dir / "firmas.hdb"), str(fichero), limite=60)
        veredicto = salida("bash", "-c", 'source "$1"; clamav_veredicto "$2" "$3"', "_", str(RAIZ / CLAMAV_LIB),
                           r.stdout.rstrip("\n"), str(r.returncode)).strip()
        return r.stdout.strip(), r.returncode, veredicto

    def test_amenaza_y_limpio(self):
        texto, codigo, veredicto = self.analizar(self.malo)
        self.assertEqual((codigo, veredicto), (1, "amenaza"), texto + " " + rompe(*CLAMAV))
        self.assertEqual(texto, f"{self.malo}: Prueba.Inventada.UNOFFICIAL FOUND",
                         "cambió la línea de `clamscan`. " + rompe(*CLAMAV))
        limpio = self.escribir("limpio.txt", "nada\n")
        texto, codigo, veredicto = self.analizar(limpio)
        self.assertEqual((texto, codigo, veredicto), (f"{limpio}: OK", 0, "limpio"), rompe(*CLAMAV))

    def test_con_contrasena_no_se_da_por_limpio(self):
        exigir("7z")
        a = self.escribir("a.txt", "contenido\n")
        salida("7z", "a", "-bso0", "-bsp0", "-pclave", "-mem=ZipCrypto", str(self.dir / "cifrado.zip"), str(a))
        texto, _, veredicto = self.analizar(self.dir / "cifrado.zip")
        self.assertEqual(veredicto, "incierto", texto + " " + rompe(*CLAMAV))
        self.assertIn("Heuristics.Encrypted.", texto, rompe(*CLAMAV))

    def test_lo_que_supera_un_limite_no_se_da_por_limpio(self):
        exigir("7z")
        a, b = self.escribir("a.txt", "uno\n"), self.escribir("b.txt", "dos\n")
        salida("7z", "a", "-bso0", "-bsp0", str(self.dir / "dos.zip"), str(a), str(b))
        texto, _, veredicto = self.analizar(self.dir / "dos.zip", ("--max-files", 1))
        self.assertEqual(veredicto, "incierto", texto + " " + rompe(*CLAMAV))
        self.assertIn("Heuristics.Limits.Exceeded", texto, rompe(*CLAMAV))

    def test_sin_base_de_firmas_es_error_y_no_limpio(self):
        r = correr(*opciones_de_clamscan(), "-d", str(self.dir / "no-existe"), str(self.malo), limite=60)
        self.assertGreaterEqual(r.returncode, 2, rompe(*CLAMAV))

    def test_eventd_y_los_scripts_analizan_con_las_mismas_opciones(self):
        rust = re.search(r"pub const OPCIONES[^=]*= \[(.*?)\];", leer("eventd/src/clamav.rs"), re.S)
        self.assertIsNotNone(rust, "el test ya no encuentra OPCIONES: actualízalo")
        self.assertEqual(re.findall(r'"([^"]+)"', rust[1]), opciones_de_clamscan(),
                         rompe("eventd/src/clamav.rs", CLAMAV_LIB))


class Jaula(unittest.TestCase):
    """«Lanzar aislado» con el Firejail de verdad: lo que el programa aislado ve desde dentro.

    `jaula-wayland.py` se sustituye: necesita un compositor, y su socket restringido lo prueban sus
    propios tests. Aquí solo crea el fichero del socket y lanza la orden."""

    def test_desde_dentro_no_se_llega_a_la_sesion_ni_a_la_red(self):
        exigir("firejail", "jq", "bash")
        real = shutil.which("firejail")
        with tempfile.TemporaryDirectory(dir="/tmp", prefix="gigi-jaula-") as tmp:
            t = Path(tmp)
            casa, runtime, falsos = t / "casa", t / "run", t / "bin"
            for d in (casa / ".config/hypr/scripts/lib", runtime / "hypr/firma", falsos, t / "usb"):
                d.mkdir(parents=True)
            for nombre in ("run-untrusted.sh", "lib/clamav.sh", "lib/notif.sh", "lib/firmas.sh"):
                origen = RAIZ / "hypr/scripts" / nombre
                if origen.exists():
                    shutil.copy(origen, casa / ".config/hypr/scripts" / nombre)
            (casa / ".config/hypr/scripts/jaula-wayland.py").write_text(
                "import os, sys\nopen(sys.argv[1], 'w').close()\nos.execvp(sys.argv[3], sys.argv[3:])\n")
            for f in ("wayland-9", "pipewire-0", "bus", "hypr/firma/.socket.sock"):
                (runtime / f).touch()
            informe = t / "informe"
            os.mkfifo(informe)
            for nombre, cuerpo in (("notify-send", "exit 0"), ("clamscan", "exit 0"),
                                   ("firejail", f'exec {real} "$@" > "{informe}" 2>&1')):
                (falsos / nombre).write_text(f"#!/bin/sh\n{cuerpo}\n")
                (falsos / nombre).chmod(0o755)
            sonda = t / "usb/sonda.sh"
            sonda.write_text('echo "WAYLAND $WAYLAND_DISPLAY"\n'
                             'echo "RUNTIME $(ls -A "$XDG_RUNTIME_DIR" | sort | tr "\\n" " ")"\n'
                             'echo "RED $(tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d " " | tr "\\n" " ")"\n'
                             'echo "ROOT $(awk \'$1 == 0\' /proc/self/uid_map | wc -l)"\n'
                             'echo "DBUS $(test -S /run/dbus/system_bus_socket && echo visible || echo tapado)"\n'
                             'ls /mnt >/dev/null 2>&1 && echo "MNT visible" || echo "MNT tapado"\n'
                             f'echo "HOME $(ls -A {os.environ["HOME"]!r} | tr "\\n" " ")"\n'
                             'echo FIN\n')
            r = correr("bash", str(casa / ".config/hypr/scripts/run-untrusted.sh"), str(sonda),
                       entorno={"HOME": str(casa), "XDG_CONFIG_HOME": str(casa / ".config"), "GIGISHELL_HYPR_DIR": "",
                                "XDG_RUNTIME_DIR": str(runtime), "WAYLAND_DISPLAY": "wayland-9",
                                "PATH": f"{falsos}:{os.environ['PATH']}"})
            self.assertEqual(r.returncode, 0, r.stderr)
            texto = salida("timeout", "30", "cat", str(informe), rompera=("hypr/scripts/run-untrusted.sh",),
                           limite=40)
        aviso = rompe("hypr/scripts/run-untrusted.sh (lanzar aislado)")
        dentro = dict((l.split(" ", 1) + [""])[:2] for l in texto.splitlines() if l)
        self.assertIn("FIN", dentro, f"Firejail ya no lanza el programa: {texto[-400:]}. {aviso}")
        propio = dentro["WAYLAND"]
        self.assertRegex(propio, r"^gigishell-jaula-\d+\.sock$", "la jaula usa el Wayland de la sesión. " + aviso)
        self.assertEqual(dentro["RUNTIME"].split(), sorted([propio, "pipewire-0"]),
                         "desde la jaula se ven otros sockets (Hyprland, D-Bus, Wayland de la sesión…). " + aviso)
        self.assertEqual(dentro["RED"].split(), ["lo"], "la jaula tiene red. " + aviso)
        self.assertEqual(dentro["ROOT"].strip(), "0", "dentro de la jaula existe el usuario root. " + aviso)
        self.assertEqual(dentro["DBUS"], "tapado", "la jaula ve el D-Bus del sistema. " + aviso)
        if os.path.isdir("/mnt") and os.listdir("/mnt"):
            self.assertEqual(dentro["MNT"], "tapado", "la jaula ve /mnt. " + aviso)
        # Lo que un HOME desechable trae de fábrica; cualquier otra cosa sería del usuario.
        esqueleto = set(os.listdir("/etc/skel")) | {".config", ".cache", ".local", ".Xauthority",
                                                        ".asoundrc", ".inputrc"}
        propios = set(dentro["HOME"].split()) - esqueleto
        self.assertEqual(len(propios), 0, f"la jaula ve {len(propios)} entradas del HOME real. " + aviso)


class Multimedia(unittest.TestCase):
    def test_cava_con_la_configuracion_del_shell(self):
        exigir("cava", "timeout")
        fichero = "ags/servicios/multimedia/cavaFormato.ts"
        fuente = leer(fichero)
        plantilla = re.search(r"function configuracionCava\(.*?return `\n(.*?)`\.trimStart\(\)", fuente, re.S)
        bandas = int(re.search(r"export const BANDAS = (\d+)", fuente)[1])
        escala = int(re.search(r"ESCALA_ESPECTRO = ([\d_]+)",
                               leer("ags/servicios/multimedia/normalizarEspectro.ts"))[1].replace("_", ""))
        self.assertIsNotNone(plantilla, "el test ya no encuentra la plantilla de cava: actualízalo")
        with tempfile.TemporaryDirectory() as tmp:
            audio, config = Path(tmp, "audio"), Path(tmp, "cava.conf")
            os.mkfifo(audio)
            texto = plantilla[1].replace("${BANDAS}", str(bandas)).replace("${FPS_CAVA}", "30")
            texto = texto.replace("${ESCALA_ESPECTRO}", str(escala))
            # Sin servidor de audio: la entrada es una tubería con ruido.
            texto = re.sub(r"(?s)\[input\].*?(?=\[output\])", f"[input]\nmethod = fifo\nsource = {audio}\n\n", texto)
            config.write_text(texto)
            alimentar = subprocess.Popen(["timeout", "5", "sh", "-c", 'exec cat /dev/urandom > "$1"', "_", str(audio)],
                                         stderr=subprocess.DEVNULL)
            try:
                r = correr("sh", "-c", 'timeout 4 cava -p "$1" | head -n 4', "_", str(config),
                           entorno={"HOME": tmp, "XDG_CONFIG_HOME": tmp})
            finally:
                alimentar.kill()
                alimentar.wait()
        lineas = r.stdout.splitlines()
        self.assertEqual(len(lineas), 4, f"cava no emite niveles: {r.stderr[-300:]}. {rompe(fichero)}")
        for linea in lineas:
            self.assertRegex(linea, rf"^(\d+;){{{bandas}}}$", "cambió la salida `ascii` de cava. " + rompe(fichero))
        self.assertTrue(any(int(v) > 100 for v in lineas[-1].split(";") if v),
                        "cava ignora `ascii_max_range`. " + rompe(fichero))

    def test_ffprobe_y_ffmpeg_con_los_fondos_de_video(self):
        exigir("ffmpeg", "ffprobe")
        ficheros = ("hypr/scripts/lib/preparacion_fondo.py",)
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(RAIZ / "hypr/scripts/lib"))
        import preparacion_fondo
        with tempfile.TemporaryDirectory() as tmp:
            video, foto = str(Path(tmp, "v.mkv")), str(Path(tmp, "cache", "f.jpg"))
            salida("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10:duration=2", video,
                   rompera=ficheros)
            self.assertAlmostEqual(preparacion_fondo.duracion(video), 2.0, delta=0.2,
                                   msg="ffprobe ya no da la duración. " + rompe(*ficheros))
            preparacion_fondo.extraer_fotograma(video, foto, segundo=1.0, lado_max=100)
            medidas = salida("ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0",
                             foto, rompera=ficheros).strip()
        self.assertEqual(medidas.split(",")[0], "100", "el filtro de reducción ya no hace lo mismo. " + rompe(*ficheros))


class Escritorio(unittest.TestCase):
    def test_kitty_acepta_la_configuracion_compartida(self):
        exigir("kitty")
        config = RAIZ.parent / ".config/kitty/kitty.conf"
        if not config.is_file():
            self.skipTest("sin configuración compartida de kitty")
        sonda = ("import sys\nfrom kitty.config import load_config\nmalas = []\n"
                 "load_config(sys.argv[-1], accumulate_bad_lines=malas)\n"
                 "for b in malas: print('MALA', b.number, b.exception)\nprint('LEIDA')")
        r = correr("kitty", "+runpy", sonda, str(config), limite=40)
        texto = r.stdout + r.stderr
        self.assertIn("LEIDA", texto, texto[-400:] + " (el test ya no sabe preguntar a kitty: actualízalo)")
        self.assertEqual([l for l in texto.splitlines() if "MALA" in l or "unknown config key" in l], [],
                         "este kitty rechaza parte del config. " + rompe(".config/kitty/"))

    def test_perfil_de_dolphin_con_el_kconfig_instalado(self):
        exigir("kreadconfig6", "kwriteconfig6")
        script = RAIZ / "bin/configurar-dolphin.sh"
        with tempfile.TemporaryDirectory() as tmp:
            entorno = {"HOME": tmp, "XDG_CONFIG_HOME": tmp, "XDG_CACHE_HOME": tmp}
            salida("bash", str(script), entorno=entorno, rompera=("bin/configurar-dolphin.sh",))
            salida("bash", str(script), "--check", entorno=entorno, rompera=("bin/configurar-dolphin.sh",))
            self.assertIn("[PreviewSettings]", Path(tmp, "dolphinrc").read_text(),
                          rompe("bin/configurar-dolphin.sh"))

    def test_xdg_resuelve_la_app_predeterminada_y_las_carpetas(self):
        exigir("xdg-mime", "xdg-user-dir")
        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            (t / "datos/applications").mkdir(parents=True)
            (t / "datos/applications/inventado.desktop").write_text(
                "[Desktop Entry]\nType=Application\nName=Inventado\nExec=/usr/bin/env\nMimeType=inode/directory;\n")
            (t / "mimeapps.list").write_text("[Default Applications]\ninode/directory=inventado.desktop\n")
            (t / "user-dirs.dirs").write_text('XDG_DOWNLOAD_DIR="$HOME/Bajadas"\n')
            (t / "Bajadas").mkdir()
            entorno = {"HOME": tmp, "XDG_CONFIG_HOME": tmp, "XDG_DATA_HOME": str(t / "datos"),
                       "XDG_CONFIG_DIRS": str(t / "nada"), "XDG_DATA_DIRS": str(t / "nada") + ":/usr/share",
                       "DISPLAY": "", "WAYLAND_DISPLAY": ""}
            self.assertEqual(salida("xdg-mime", "query", "default", "inode/directory", entorno=entorno).strip(),
                             "inventado.desktop", rompe("hypr/scripts/abrir-gestor-archivos.sh"))
            self.assertEqual(salida("xdg-user-dir", "DOWNLOAD", entorno=entorno).strip(), str(t / "Bajadas"),
                             rompe("eventd/src/descargas.rs"))


if __name__ == "__main__":
    unittest.main()
