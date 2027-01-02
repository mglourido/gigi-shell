"""systemd, discos, procesos y paquetes: las órdenes y los formatos que el shell interpreta y que
`sistema.test.py` no cubre.

Todo son consultas sin root o la ayuda del programa; donde hace falta un fichero, es temporal."""

import os
import re
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, leer_sistema, rompe, salida


def ayuda(*orden):
    r = correr(*orden)
    return r.stdout + r.stderr


class Opciones(unittest.TestCase):
    def ofrece(self, orden, esperadas, *ficheros):
        exigir(orden[0])
        texto = ayuda(*orden)
        for opcion in esperadas:
            self.assertRegex(texto, rf"(?<![\w-]){re.escape(opcion)}(?![\w-])",
                             f"`{' '.join(orden)}` ya no ofrece {opcion}. {rompe(*ficheros)}")

    def test_systemctl(self):
        self.ofrece(["systemctl", "--help"],
                    ["freeze", "thaw", "suspend-then-hibernate", "is-failed", "list-units", "--plain", "--type",
                     "--failed"],  # `--no-legend` no sale en la ayuda: lo prueba `Systemd` ejecutándolo
                    "ags/servicios/energia/suspensionFalsa/congelarApps.ts", "eventd/src/sondeos.rs")

    def test_systemd_run(self):
        self.ofrece(["systemd-run", "--help"],
                    ["--user", "--quiet", "--collect", "--unit", "--property", "--setenv"],
                    "ags/servicios/dispositivos/tecladoVirtual.ts")

    def test_loginctl_y_journalctl(self):
        self.ofrece(["loginctl", "--help"], ["lock-session"], "hypr/hypridle.conf")
        self.ofrece(["journalctl", "--help"], ["--vacuum-size"], "system/limpieza/gigishell-limpieza.sh")

    def test_las_unidades_de_impresion_y_ubicacion(self):
        ficheros = ("ags/servicios/dispositivos/printers.ts", "ags/servicios/sistema/fechaHoraLinux.ts")
        exigir("systemctl")
        self.assertNotEqual(correr("systemctl", "list-unit-files", "gigishell-no-existe.service").returncode, 0,
                            "una unidad inexistente ya no da error: se intentaría activar. " + rompe(*ficheros))
        for programa, unidades in (("/usr/bin/cupsd", ("cups.socket", "cups.service")),   # solo root lo ejecuta
                                   ("/usr/lib/geoclue", ("geoclue.service",))):
            if not os.path.exists(programa):
                continue
            for unidad in unidades:
                r = correr("systemctl", "list-unit-files", unidad)
                self.assertIn(unidad, r.stdout, f"el paquete ya no trae {unidad}. {rompe(*ficheros)}")

    def test_timedatectl(self):
        self.ofrece(["timedatectl", "--help"], ["show", "set-time", "set-timezone", "set-ntp", "list-timezones",
                                                 "--property", "--value"],
                    "ags/servicios/sistema/fechaHoraLinux.ts")

    def test_udisksctl(self):
        for orden in ("mount", "unmount", "power-off"):
            self.ofrece(["udisksctl", orden, "--help"], ["-b", "--no-user-interaction"],
                        "hypr/scripts/usb-open.sh", "hypr/scripts/usb-eject.sh", "hypr/scripts/usb-repair.sh")

    def test_btrfs_y_snapper(self):
        ficheros = ("system/hibernacion/gigishell-hibernacion-setup.sh", "system/limpieza/gigishell-limpieza.sh")
        self.ofrece(["btrfs", "filesystem", "mkswapfile", "--help"], ["--size", "--uuid", "clear"], *ficheros)
        self.ofrece(["btrfs", "inspect-internal", "map-swapfile", "--help"], ["--resume-offset"], *ficheros)
        self.ofrece(["btrfs", "subvolume", "list", "--help"], ["-s"], *ficheros)
        if correr("sh", "-c", "command -v snapper").returncode == 0:
            self.ofrece(["snapper", "--help"], ["--machine-readable"], *ficheros)

    def test_initcpio_para_hibernar(self):
        if not Path("/usr/lib/initcpio/install").is_dir():
            self.skipTest("el initramfs no es de mkinitcpio")
        self.assertTrue(any(Path("/usr/lib/initcpio/install", h).exists() for h in ("resume", "systemd")),
                        "mkinitcpio ya no trae cómo reanudar desde hibernación. " + rompe("system/hibernacion/"))


class Systemd(unittest.TestCase):
    def setUp(self):
        exigir("systemctl", "timedatectl")

    def unidades(self, *args):
        r = correr("systemctl", *args, "--no-legend", "--plain")
        if r.returncode != 0:
            self.skipTest("sin systemd en marcha")
        return r.stdout.splitlines()

    def test_la_primera_columna_de_list_units_es_la_unidad(self):
        # Sin `--plain` (o si dejara de bastar) delante iría «●» y ese sería el «nombre».
        ficheros = ("eventd/src/sondeos.rs", "hypr/scripts/boot-healthcheck.sh",
                    "ags/servicios/energia/suspensionFalsa/scopesApps.ts")
        for args in (["list-units", "--type=service"], ["--user", "list-units", "--type=scope"], ["--failed"]):
            for linea in self.unidades(*args):
                if linea.strip():
                    self.assertRegex(linea.split()[0], r"^\S+\.(service|scope|socket|mount|timer|path|swap|"
                                     r"device|target|slice|automount)$", rompe(*ficheros))

    def test_valores_de_timedatectl(self):
        fichero = "ags/servicios/sistema/fechaHoraLinux.ts"
        r = correr("timedatectl", "show", "-p", "NTP", "--value")
        if r.returncode != 0:
            self.skipTest("sin timedated")
        self.assertIn(r.stdout.strip(), ("yes", "no"), rompe(fichero))
        self.assertRegex(salida("timedatectl", "show", "-p", "Timezone", "--value", rompera=(fichero,)).strip(),
                         r"^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$", rompe(fichero))
        self.assertIn("Europe/Madrid", salida("timedatectl", "list-timezones", rompera=(fichero,)).split(),
                      rompe(fichero))


class Discos(unittest.TestCase):
    def test_df_que_lee_el_monitor_de_disco(self):
        exigir("df", "bash")
        fichero = "hypr/scripts/disk-monitor.sh"
        fuente = leer(fichero)
        orden = re.search(r"done < <\((df -B1 .*?) 2>/dev/null \| tail", fuente)
        patron = re.search(r'\[\[ "\$linea" =~ (\S.*?) \]\] \|\| continue', fuente)
        self.assertTrue(orden and patron, "el test ya no encuentra la orden de df y su patrón: actualízalo")
        guion = (f'patron=\'{patron[1]}\'; {orden[1]} | tail -n +2 | while IFS= read -r linea; do\n'
                 '  [[ "$linea" =~ $patron && -d "${BASH_REMATCH[2]}" ]] || echo NO; echo FILA; done')
        texto = salida("bash", "-c", guion, rompera=(fichero,))
        self.assertIn("FILA", texto, "df no da filas. " + rompe(fichero))
        self.assertNotIn("NO", texto.split(), "cambió la salida de `df --output`. " + rompe(fichero))

    def test_df_h_y_porcentaje(self):
        exigir("df")
        lineas = salida("df", "-h").splitlines()[1:]
        ficheros = ("hypr/scripts/boot-healthcheck.sh", "hypr/scripts/limpieza-arranque.sh")
        self.assertTrue(any(re.match(r"\S+\s+\S+\s+\S+\s+\S+\s+\d+%\s+/", l) for l in lineas), rompe(*ficheros))
        self.assertRegex(salida("df", "--output=pcent", "/", rompera=ficheros).splitlines()[-1].strip(),
                         r"^\d+%$", rompe(*ficheros))


class Procesos(unittest.TestCase):
    def test_fuser_da_solo_los_pid_por_stdout(self):
        exigir("fuser")
        ficheros = ("hypr/scripts/camara-monitor.sh", "system/camara/gigishell-camara.sh",
                    "hypr/scripts/gestos/gestos.py")
        with tempfile.NamedTemporaryFile() as f:
            r = correr("fuser", f.name)
            self.assertEqual(r.returncode, 0, "fuser ya no ve quién tiene abierto un fichero. " + rompe(*ficheros))
            self.assertEqual(r.stdout.split(), [str(os.getpid())],
                             "fuser mezcla algo más que los PID en stdout. " + rompe(*ficheros))
        self.assertNotEqual(correr("fuser", "/nonexistent-gigishell").returncode, 0, rompe(*ficheros))

    def test_lsof_de_un_directorio(self):
        exigir("lsof")
        fichero = "hypr/scripts/usb-eject.sh"
        with tempfile.TemporaryDirectory() as tmp, open(Path(tmp, "abierto"), "w"):
            lineas = correr("lsof", "+D", tmp).stdout.splitlines()
        self.assertGreaterEqual(len(lineas), 2, "lsof +D ya no lista el fichero abierto. " + rompe(fichero))
        self.assertTrue(lineas[0].startswith("COMMAND "), rompe(fichero))


class Pacman(unittest.TestCase):
    def setUp(self):
        exigir("pacman", "awk")
        self.base = Path("/var/lib/pacman/local")
        if not self.base.is_dir():
            self.skipTest("sin base local de pacman")
        self.helper = "system/limpieza/gigishell-limpieza.sh"

    def instalados(self):
        """El mismo awk con el que la limpieza de root decide qué paquete en caché sobra."""
        programa = re.search(r"done < <\(awk '(/\^%NAME%\$/.*?)' /var/lib/pacman/local/\*/desc", leer(self.helper), re.S)
        self.assertIsNotNone(programa, "el test ya no encuentra el awk del helper: actualízalo")
        texto = salida("awk", programa[1], *map(str, self.base.glob("*/desc")), rompera=(self.helper,))
        return {n: f"{v} {a}" for n, v, a in (l.split("\t") for l in texto.splitlines())}

    def test_la_base_local_se_lee_entera(self):
        # Si el formato cambiara, un paquete instalado parecería sobrante y se borraría su caché.
        leidos = self.instalados()
        reales = dict(l.split() for l in salida("pacman", "-Q", rompera=(self.helper,)).splitlines())
        # Solo cuántos: la lista de paquetes instalados no se imprime.
        self.assertEqual(len(set(leidos) ^ set(reales)), 0, "cambió `desc`. "
                         + rompe(self.helper, "almacenamiento/src/pacman.rs"))
        distintos = sum(leidos[n].rsplit(" ", 1)[0] != v for n, v in reales.items())
        self.assertEqual(distintos, 0, rompe(self.helper, "almacenamiento/src/pacman.rs"))

    def test_los_nombres_de_la_cache_casan_con_lo_instalado(self):
        nombres = [f.name for f in Path("/var/cache/pacman/pkg").glob("*.pkg.tar*") if f.suffix != ".sig"]
        if not nombres:
            self.skipTest("caché de paquetes vacía")
        patron = re.search(r'\[\[ "\$base" =~ (\S+) \]\] \|\| continue', leer(self.helper))
        self.assertIsNotNone(patron, "el test ya no encuentra el patrón del helper: actualízalo")
        instalados, iguales = self.instalados(), 0
        for nombre in nombres:
            if nombre.endswith(".part"):
                continue
            partes = re.match(patron[1], nombre.split(".pkg.tar")[0])
            self.assertTrue(partes, f"nombre de paquete que el helper no entiende: {nombre}. {rompe(self.helper)}")
            iguales += instalados.get(partes[1]) == f"{partes[2]} {partes[3]}"
        self.assertGreater(iguales, 0, "ningún fichero de la caché casa con una versión instalada: "
                           "la limpieza lo borraría todo. " + rompe(self.helper))

    def test_tamano_instalado_de_qi(self):
        texto = salida("pacman", "-Qi", "pacman", rompera=(self.helper,))
        self.assertRegex(texto, r"(?m)^Installed Size\s*: \d+(\.\d+)? (B|KiB|MiB|GiB)$", rompe(self.helper))

    def test_huerfanos(self):
        r = correr("pacman", "-Qtdq")
        self.assertIn(r.returncode, (0, 1), rompe(self.helper))
        if r.returncode == 1:  # el helper lo toma por «no hay huérfanos» solo si no escribió nada
            self.assertEqual(r.stdout.strip(), "", rompe(self.helper))

    def test_formato_de_las_actualizaciones_pendientes(self):
        # Con la base ya sincronizada del sistema: no usa la red. checkupdates imprime lo mismo.
        # El monitor distingue «nada pendiente» de un fallo por stderr: los dos salen con 1.
        self.assertTrue(correr("pacman", "-Qu", "--config", "/noexiste").stderr.strip(),
                        rompe("hypr/scripts/updates-monitor.sh"))
        r = correr("pacman", "-Qu")
        lineas = r.stdout.splitlines()
        if not lineas:
            self.assertEqual((r.returncode, r.stderr.strip()), (1, ""), rompe("hypr/scripts/updates-monitor.sh"))
            self.skipTest("sin actualizaciones pendientes")
        for linea in lineas:
            self.assertRegex(linea, r"^\S+ \S+ -> \S+( \[ignored\])?$", rompe("hypr/scripts/updates-monitor.sh"))


class Modulos(unittest.TestCase):
    def test_version_del_modulo_de_nvidia(self):
        exigir("modinfo")
        if not leer_sistema("/sys/module/nvidia/version"):
            self.skipTest("sin módulo nvidia")
        self.assertRegex(salida("modinfo", "-F", "version", "nvidia", rompera=("eventd/src/sistema.rs",)).strip(),
                         r"^\d+\.\d+", rompe("eventd/src/sistema.rs"))


if __name__ == "__main__":
    unittest.main()
