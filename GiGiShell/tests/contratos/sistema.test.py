"""systemd, logind, udev, discos, paquetes y utilidades del escritorio: lo que el shell interpreta.

Todo son consultas sin root. `smartctl` se llama sin privilegios a propósito (no llega a tocar el
disco) y de pacman solo se usa lo que no sincroniza ni instala."""

import glob
import json
import os
import re
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe, salida

LOGIND = ["busctl", "--system"]
LOGIN1 = ("org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager")


class Logind(unittest.TestCase):
    def setUp(self):
        exigir("busctl")
        if correr(*LOGIND, "status", LOGIN1[0]).returncode != 0:
            self.skipTest("sin logind")

    def test_propiedades_que_se_leen(self):
        ficheros = ("hypr/scripts/lib/inhibidor.sh", "hypr/gigishell/boton-apagado.lua",
                    "ags/servicios/energia/botonEncendido.ts")
        for propiedad in ("BlockInhibited", "HandlePowerKey"):
            texto = salida(*LOGIND, "get-property", *LOGIN1, propiedad, rompera=ficheros).strip()
            self.assertRegex(texto, r'^s ".*"$', f"cambió la forma de {propiedad}. {rompe(*ficheros)}")

    def test_metodo_y_senal(self):
        ficheros = ("ags/servicios/energia/inhibidorApagado.ts", "ags/servicios/sistema/reanudacion.ts")
        texto = salida(*LOGIND, "introspect", *LOGIN1, rompera=ficheros)
        self.assertRegex(texto, r"(?m)^\.Inhibit\s+method\s+ssss\s+h\b", rompe(*ficheros))
        self.assertRegex(texto, r"(?m)^\.PrepareForSleep\s+signal\s+b\b", rompe(*ficheros))

    def test_systemd_inhibit_no_recorta_las_columnas(self):
        exigir("systemd-inhibit")
        inhibidores = salida(*LOGIND, "call", *LOGIN1, "ListInhibitors")
        if '"GiGiShell"' not in inhibidores or "handle-lid-switch" not in inhibidores:
            self.skipTest("el inhibidor de la tapa no está puesto")
        # Mismo entorno que AGS: sin forzar idioma ni ancho.
        lineas = correr("systemd-inhibit", "--list", "--no-legend", "--no-pager",
                        entorno={"LC_ALL": os.environ.get("LC_ALL", ""), "COLUMNS": ""}).stdout.splitlines()
        self.assertTrue(any("GiGiShell" in l and "handle-lid-switch" in l for l in lineas),
                        "la lista ya no muestra quién y qué en la misma línea. "
                        + rompe("ags/servicios/energia/tapaPortatil.ts"))


class Udisks(unittest.TestCase):
    FICHEROS = ("ags/servicios/usb/udisks.ts", "hypr/scripts/usb-monitor.sh", "hypr/scripts/usb-repair.sh")

    def test_interfaces_y_propiedades(self):
        exigir("busctl")
        # `status` no activa el servicio; introspect sí lo haría, así que solo si ya está.
        if correr(*LOGIND, "status", "org.freedesktop.UDisks2").returncode != 0:
            self.skipTest("udisks2 no está en marcha")
        arbol = salida(*LOGIND, "tree", "--list", "org.freedesktop.UDisks2", rompera=self.FICHEROS)
        vistas = {}
        for ruta in re.findall(r"/org/freedesktop/UDisks2/(?:block_devices|drives)/\S+", arbol):
            texto = salida(*LOGIND, "introspect", "org.freedesktop.UDisks2", ruta, rompera=self.FICHEROS)
            interfaz = None
            for linea in texto.splitlines():
                campos = linea.split()
                if len(campos) >= 2 and campos[1] == "interface":
                    interfaz = campos[0]
                elif campos and interfaz:
                    vistas.setdefault(interfaz, set()).add(campos[0].lstrip("."))
        base = "org.freedesktop.UDisks2."
        esperado = {
            "Block": {"PreferredDevice", "Device", "Drive", "IdUsage", "IdType", "IdLabel", "IdUUID", "Size",
                      "HintIgnore"},
            "Drive": {"ConnectionBus", "MediaAvailable", "Vendor", "Model"},
            "Filesystem": {"MountPoints", "Check", "Repair"},
        }
        for interfaz, miembros in esperado.items():
            if base + interfaz not in vistas:
                if interfaz == "Filesystem":
                    continue
                self.fail(f"udisks ya no publica {base}{interfaz}. {rompe(*self.FICHEROS)}")
            self.assertEqual(miembros - vistas[base + interfaz], set(),
                             f"faltan miembros en {interfaz}. {rompe(*self.FICHEROS)}")


class Udev(unittest.TestCase):
    def test_monitor(self):
        exigir("udevadm")
        ayuda = correr("udevadm", "monitor", "--help").stdout
        for opcion in ("--udev", "--subsystem-match", "--property"):
            self.assertIn(opcion, ayuda, rompe("hypr/scripts/usb-monitor.sh", "hypr/scripts/battery-monitor.sh"))

    def test_propiedades_de_las_camaras(self):
        exigir("udevadm")
        nodos = glob.glob("/dev/video*")
        if not nodos:
            self.skipTest("sin cámara")
        ficheros = ("hypr/scripts/camara-monitor.sh", "hypr/scripts/gestos/gestos.py",
                    "ags/servicios/camara/dispositivos.ts")
        # Solo lee la base de datos de udev: no abre la cámara.
        fichas = [salida("udevadm", "info", "--query=property", f"--name={n}", rompera=ficheros) for n in nodos]
        self.assertTrue(any(re.search(r"(?m)^ID_V4L_CAPABILITIES=.*:capture:", f) for f in fichas),
                        "udev ya no marca los nodos de captura. " + rompe(*ficheros))
        self.assertTrue(any(re.search(r"(?m)^ID_V4L_PRODUCT=.", f) for f in fichas), rompe(*ficheros))

    def test_reglas_propias(self):
        exigir("udevadm")
        for regla in sorted((RAIZ / "system").glob("**/*.rules")):
            r = correr("udevadm", "verify", "--no-summary", str(regla))
            self.assertEqual(r.returncode, 0, f"{r.stdout}{r.stderr}{rompe(str(regla.relative_to(RAIZ)))}")


class Discos(unittest.TestCase):
    def test_lsblk_en_pares(self):
        exigir("lsblk")
        casos = [
            (["-dnb", "-P"], "NAME,MODEL,SIZE,TRAN,ROTA,REV,RM", ("ags/modulos/ajustes/sistema/informacion.ts",)),
            (["-P", "-bno"], "NAME,SIZE,FSTYPE,TYPE", ("hypr/scripts/usb-open.sh",)),
            (["-snP", "-o"], "NAME,TYPE", ("ags/modulos/ajustes/sistema/informacion.ts",)),
        ]
        for opciones, columnas, ficheros in casos:
            orden = ["lsblk", *opciones]
            orden += ["-o", columnas] if opciones[-1] == "-P" else [columnas]
            texto = salida(*orden, rompera=ficheros).strip()
            if not texto:
                self.skipTest("lsblk no ve discos")
            esperado = " ".join(f'{c}="[^"]*"' for c in columnas.split(","))
            self.assertRegex(texto.splitlines()[0], f"^{esperado}$", rompe(*ficheros))

    def test_findmnt_de_la_raiz(self):
        exigir("findmnt")
        ficheros = ("system/hibernacion/gigishell-hibernacion-setup.sh",
                    "ags/modulos/ajustes/sistema/informacion.ts")
        for campo in ("SOURCE", "FSTYPE"):
            self.assertTrue(salida("findmnt", "-no", campo, "/", rompera=ficheros).strip(), rompe(*ficheros))

    def test_smartctl_sin_permiso_se_reconoce(self):
        exigir("smartctl")
        if os.geteuid() == 0:
            self.skipTest("como root leería el disco")
        discos = sorted(glob.glob("/dev/nvme[0-9]n1") + glob.glob("/dev/sd[a-z]"))
        if not discos or os.access(discos[0], os.R_OK):
            self.skipTest("sin un disco vedado a este usuario")
        r = correr("smartctl", "-H", discos[0])
        texto = r.stdout + r.stderr
        self.assertRegex(texto, r"(?i)Permission denied|unable to detect|open device.*failed",
                         "cambió el error sin root: se daría un disco por sano. "
                         + rompe("hypr/scripts/boot-healthcheck.sh", "eventd/src/sondeos.rs"))


class Journal(unittest.TestCase):
    def test_campos_que_lee_el_monitor_de_seguridad(self):
        exigir("journalctl")
        r = correr("journalctl", "-k", "-b", "-n", "1", "-o", "json", "--no-pager", "-q")
        if r.returncode != 0 or not r.stdout.strip():
            self.skipTest("sin permiso para leer el journal del sistema")
        entrada = json.loads(r.stdout.splitlines()[0])
        ficheros = ("eventd/src/journal.rs",)
        self.assertEqual(entrada.get("_TRANSPORT"), "kernel", rompe(*ficheros))
        self.assertEqual(entrada.get("SYSLOG_IDENTIFIER"), "kernel", rompe(*ficheros))
        self.assertIn("MESSAGE", entrada, rompe(*ficheros))

    def test_opciones_del_chequeo_de_arranque(self):
        exigir("journalctl")
        r = correr("journalctl", "-b", "-p", "err", "-n", "1", "--no-pager", "-q")
        self.assertEqual(r.returncode, 0, r.stderr + rompe("hypr/scripts/boot-healthcheck.sh"))

    def test_tiempo_de_arranque(self):
        exigir("systemd-analyze")
        r = correr("systemd-analyze")
        if r.returncode != 0:
            self.skipTest("el arranque aún no ha terminado")
        self.assertRegex(r.stdout.splitlines()[0], r"^Startup finished in .* = [0-9a-z. ]+s",
                         rompe("hypr/scripts/boot-healthcheck.sh"))


class Paquetes(unittest.TestCase):
    def setUp(self):
        exigir("pacman")

    def test_consultas_de_pacman(self):
        desinstalar = "hypr/scripts/desinstalar-app.sh"
        self.assertEqual(salida("pacman", "-Qoq", "/usr/bin/pacman", rompera=(desinstalar,)).strip(), "pacman",
                         rompe(desinstalar))
        sueltos = salida("pacman", "-Qtq", rompera=(desinstalar,)).split()  # nada depende de ellos
        if sueltos:
            lista = salida("pacman", "-Rs", "--print", "--print-format", "%n", "--", sueltos[0],
                           rompera=(desinstalar,)).split()
            self.assertIn(sueltos[0], lista, rompe(desinstalar))

    def test_checkupdates_y_la_base_de_datos(self):
        exigir("checkupdates", "pacman-conf")
        ficheros = ("hypr/scripts/updates-monitor.sh",)
        ayuda = correr("checkupdates", "--help").stdout
        for opcion in ("--nosync", "CHECKUPDATES_DB", "checkup-db-"):
            self.assertIn(opcion, ayuda, rompe(*ficheros))
        self.assertTrue(Path(salida("pacman-conf", "DBPath", rompera=ficheros).strip(), "local").is_dir(),
                        rompe(*ficheros))

    def test_marca_de_la_ultima_actualizacion(self):
        registro = Path("/var/log/pacman.log")
        if not registro.is_file():
            self.skipTest("sin pacman.log")
        lineas = registro.read_text(errors="replace").splitlines()[-4000:]
        marcas = [l for l in lineas if "starting full system upgrade" in l]
        if not marcas:
            self.skipTest("sin actualizaciones recientes en el registro")
        self.assertRegex(marcas[-1], r"^\[\d{4}-\d\d-\d\dT\d\d:\d\d",
                         rompe("ags/modulos/ajustes/sistema/informacion.ts"))


class OpcionesDeHardware(unittest.TestCase):
    """Solo la ayuda: ejecutarlos de verdad abriría la cámara o sondearía los buses del monitor."""

    def opciones(self, programa, args, esperadas, *ficheros):
        exigir(programa)
        r = correr(programa, *args)
        for opcion in esperadas:
            self.assertIn(opcion, r.stdout + r.stderr, f"{programa} ya no tiene {opcion}. {rompe(*ficheros)}")

    def test_v4l2_ctl(self):
        self.opciones("v4l2-ctl", ["--help-all"],
                      ["--list-formats-ext", "--list-ctrls-menus", "--set-ctrl", "--device"],
                      "ags/servicios/camara/")

    def test_ddcutil(self):
        self.opciones("ddcutil", ["--help"], ["detect", "getvcp", "setvcp", "--terse", "--bus", "--noverify"],
                      "ags/servicios/pantalla/brightness.ts", "brillo/src/main.rs")

    def test_playerctl(self):
        self.opciones("playerctl", ["--help"], ["--player", "metadata", "play-pause", "previous", "next"],
                      "hypr/gigishell/keybinds.lua", "ags/servicios/multimedia/controlReproductor.ts")

    def test_perfiles_de_energia(self):
        fichero = "ags/servicios/energia/suspensionFalsa/perfilEnergia.ts"
        exigir("powerprofilesctl")
        r = correr("powerprofilesctl", "get")
        if r.returncode != 0:
            self.skipTest("sin demonio de perfiles de energía")
        self.assertIn(r.stdout.strip(), ("performance", "balanced", "power-saver"), rompe(fichero))


class Escritorio(unittest.TestCase):
    def test_claves_de_gsettings(self):
        exigir("gsettings")
        claves = {"org.gnome.desktop.interface": ("color-scheme", "icon-theme", "cursor-size", "cursor-theme"),
                  "org.gnome.desktop.a11y.applications": ("screen-keyboard-enabled",)}
        for esquema, nombres in claves.items():
            existentes = salida("gsettings", "list-keys", esquema,
                                rompera=("ags/servicios/dispositivos/", "hypr/gigishell/autostart.lua")).split()
            for clave in nombres:
                self.assertIn(clave, existentes, f"{esquema} ya no tiene {clave}. "
                              + rompe("ags/servicios/dispositivos/", "hypr/gigishell/autostart.lua"))

    def test_opciones_de_notify_send(self):
        exigir("notify-send")
        ayuda = correr("notify-send", "--help").stdout
        for opcion in ("--app-name", "--hint", "--urgency", "--expire-time", "--icon", "--action", "--wait",
                       "--replace-id", "--print-id"):
            self.assertIn(opcion, ayuda, rompe("hypr/scripts/lib/notif.sh", "eventd/src/notif.rs"))

    def test_opciones_de_inotifywait(self):
        exigir("inotifywait")
        r = correr("inotifywait", "--help")
        for opcion in ("--monitor", "--event", "--format", "--quiet"):
            self.assertIn(opcion, r.stdout + r.stderr,
                          rompe("hypr/scripts/camara-monitor.sh", "hypr/scripts/updates-monitor.sh"))


if __name__ == "__main__":
    unittest.main()
