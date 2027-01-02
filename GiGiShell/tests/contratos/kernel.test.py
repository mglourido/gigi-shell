"""Rutas y formatos de /proc y /sys que el shell lee a pelo: lo que una actualización del kernel mueve.

Solo lectura. Los atributos de una GPU suspendida no se leen (leerlos la despertaría)."""

import glob
import os
import re
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, leer_sistema, rompe, salida


def lineas(ruta):
    texto = leer_sistema(ruta)
    return texto.splitlines() if texto else []


class Proc(unittest.TestCase):
    def test_stat_meminfo_uptime(self):
        ficheros = ("ags/servicios/sistema/recursosDatos.ts",
                    "ags/modulos/orion/services/estadisticasHardware.ts", "eventd/src/sistema.rs")
        stat = lineas("/proc/stat")
        self.assertRegex(stat[0], r"^cpu\s+(\d+\s+){7,}\d+", rompe(*ficheros))
        self.assertTrue(any(re.match(r"btime \d+$", l) for l in stat),
                        "/proc/stat sin btime. " + rompe("ags/modulos/notificaciones/cleanup/bootDetect.ts"))
        meminfo = "\n".join(lineas("/proc/meminfo"))
        for campo in ("MemTotal", "MemAvailable", "SwapTotal"):
            self.assertRegex(meminfo, rf"(?m)^{campo}:\s+\d+ kB$", rompe(*ficheros))
        self.assertRegex(leer_sistema("/proc/uptime") or "", r"^\d+\.\d+ ", rompe(*ficheros))

    def test_ficha_de_un_proceso(self):
        ficheros = ("ags/servicios/juegos/evidencia.ts", "ags/modulos/medicion-arranque/edadHyprland.ts",
                    "hypr/gigishell/anclaje-temprano.lua", "guardian/src/proceso.rs")
        stat = leer_sistema("/proc/self/stat")
        campos = stat.rsplit(") ", 1)[1].split()
        self.assertGreater(int(campos[19]), 0, "el campo 22 (inicio) no está. " + rompe(*ficheros))
        estado = Path("/proc/self/status").read_text()
        for campo in ("Tgid", "PPid", "Uid"):
            self.assertRegex(estado, rf"(?m)^{campo}:\s+\d+", rompe(*ficheros))
        self.assertTrue(os.readlink("/proc/self/exe"), rompe(*ficheros))

    def test_red_montajes_y_version(self):
        red = lineas("/proc/net/dev")
        self.assertIn("Receive", red[0], rompe("ags/servicios/red/velocidadRed.ts"))
        for linea in red[2:]:
            self.assertEqual(len(linea.split(":", 1)[1].split()), 16,
                             "cambiaron las columnas de /proc/net/dev. "
                             + rompe("ags/servicios/red/velocidadRed.ts"))
        montajes = lineas("/proc/self/mountinfo")
        self.assertTrue(montajes and all(" - " in l for l in montajes), rompe("guardian/src/daemon.rs"))
        self.assertRegex(leer_sistema("/proc/sys/kernel/osrelease") or "", r"^\d+\.\d+",
                         rompe("eventd/src/sistema.rs"))
        try:
            core_pattern = Path("/proc/sys/kernel/core_pattern").read_text(errors="replace")
        except (FileNotFoundError, PermissionError):
            self.skipTest("el contenedor no expone /proc/sys/kernel/core_pattern")
        self.assertIsNotNone(core_pattern, rompe("eventd/src/sistema.rs"))


class FichaDelEquipo(unittest.TestCase):
    """Ajustes > Sistema > Información: si un nombre cambia, la fila queda vacía sin error."""

    FICHERO = "ags/servicios/sistema/informacionLinux.ts"

    def test_cpuinfo(self):
        texto = leer_sistema("/proc/cpuinfo") or ""
        if "model name" not in texto and os.uname().machine != "x86_64":
            self.skipTest("cpuinfo de otra arquitectura")
        for patron in (r"^model name\s*:\s*(.+)$", r"^cpu cores\s*:\s*(\d+)$", r"^siblings\s*:\s*(\d+)$"):
            self.assertRegex(texto, re.compile(patron, re.M), rompe(self.FICHERO))

    def test_identificacion_de_la_placa(self):
        base = Path("/sys/devices/virtual/dmi/id")
        if not base.is_dir():
            self.skipTest("equipo sin DMI")
        for nombre in ("sys_vendor", "product_name", "board_vendor", "board_name", "bios_vendor", "bios_version",
                       "bios_date"):
            self.assertIsNotNone(leer_sistema(str(base / nombre)), f"falta dmi/id/{nombre}. {rompe(self.FICHERO)}")

    def test_cache_y_frecuencias_de_la_cpu(self):
        cpu = Path("/sys/devices/system/cpu/cpu0")
        if (cpu / "cpufreq").is_dir():
            for nombre in ("scaling_governor", "scaling_driver", "cpuinfo_min_freq", "cpuinfo_max_freq"):
                self.assertTrue(leer_sistema(str(cpu / "cpufreq" / nombre)), f"cpufreq sin {nombre}. "
                                + rompe(self.FICHERO))
        caches = list(cpu.glob("cache/index*"))
        if not caches:
            self.skipTest("el kernel no describe las cachés")
        for cache in caches:
            self.assertRegex(leer_sistema(str(cache / "level")) or "", r"^\d$", rompe(self.FICHERO))
            self.assertRegex(leer_sistema(str(cache / "size")) or "", r"^\d+K$", rompe(self.FICHERO))


class Bateria(unittest.TestCase):
    def test_bateria_del_equipo(self):
        base = Path("/sys/class/power_supply")
        # Las de ratones y teclados (`scope` = Device) no son la del equipo.
        del_equipo = [d.name for d in base.glob("*")
                      if leer_sistema(d / "type") == "Battery" and leer_sistema(d / "scope") != "Device"]
        if not del_equipo:
            self.skipTest("sin batería")
        ficheros = ("hypr/scripts/lib/bateria.sh", "hypr/scripts/battery-monitor.sh",
                    "ags/servicios/energia/potenciaBateria.ts")
        bat = base / sorted(del_equipo)[0]
        self.assertIn(leer_sistema(bat / "status"),
                      ("Charging", "Discharging", "Full", "Not charging", "Unknown"), rompe(*ficheros))
        self.assertTrue((bat / "capacity").exists()
                        or ((bat / "energy_now").exists() and (bat / "energy_full").exists()), rompe(*ficheros))


class Brillo(unittest.TestCase):
    def test_backlight_y_brightnessctl(self):
        paneles = glob.glob("/sys/class/backlight/*")
        if not paneles:
            self.skipTest("sin backlight")
        ficheros = ("ags/servicios/pantalla/brightness.ts", "brillo/src/main.rs")
        for campo in ("brightness", "max_brightness"):
            self.assertRegex(leer_sistema(f"{paneles[0]}/{campo}") or "", r"^\d+$", rompe(*ficheros))
        exigir("brightnessctl")
        campos = salida("brightnessctl", "-c", "backlight", "-m", rompera=ficheros).splitlines()[0].split(",")
        self.assertEqual(len(campos), 5, "`brightnessctl -m` cambió sus campos. " + rompe(*ficheros))
        self.assertTrue(campos[2].isdigit() and campos[4].isdigit(), rompe(*ficheros))

    def test_opciones_de_brightnessctl(self):
        exigir("brightnessctl")
        r = correr("brightnessctl", "--help")
        ayuda = r.stdout + r.stderr
        for opcion in ("--class", "--device", "--quiet", "--machine-readable", "--min-value"):
            self.assertIn(opcion, ayuda, rompe("ags/servicios/pantalla/brightness.ts",
                                               "ags/servicios/energia/suspensionFalsa/leds.ts"))

    def test_leds(self):
        leds = glob.glob("/sys/class/leds/*")
        if not leds:
            self.skipTest("sin LEDs")
        ficheros = ("ags/servicios/energia/suspensionFalsa/leds.ts",)
        for led in leds:
            self.assertRegex(leer_sistema(f"{led}/brightness") or "", r"^\d+$", rompe(*ficheros))
            gatillo = leer_sistema(f"{led}/trigger")
            if gatillo:
                self.assertRegex(gatillo, r"\[[^\]]+\]", "`trigger` ya no marca el activo. " + rompe(*ficheros))


class Temperatura(unittest.TestCase):
    def test_el_monitor_encuentra_el_sensor_de_la_cpu(self):
        nombres = {leer_sistema(f"{h}/name") for h in glob.glob("/sys/class/hwmon/hwmon*")}
        if not nombres & {"coretemp", "k10temp", "zenpower"}:
            self.skipTest("sin sensor de CPU conocido")
        ficheros = ("hypr/scripts/temp-monitor.sh",)
        fuente = leer(ficheros[0])
        bloque = re.search(r'^CPU_TEMP_PATH=""\n.*?^done$', fuente, re.M | re.S)
        self.assertIsNotNone(bloque, "el test ya no encuentra el bloque de detección: actualízalo")
        ruta = salida("bash", "-c", bloque[0] + '\nprintf %s "$CPU_TEMP_PATH"', rompera=ficheros)
        self.assertTrue(ruta, "no encuentra ninguna etiqueta conocida en el hwmon de la CPU. " + rompe(*ficheros))
        grados = int(leer_sistema(ruta)) / 1000
        self.assertTrue(5 < grados < 120, f"{grados} °C. {rompe(*ficheros)}")

    def test_salida_de_sensors(self):
        exigir("sensors")
        texto = correr("sensors", entorno={"LC_ALL": os.environ.get("LC_ALL", "")}).stdout
        nombres = {leer_sistema(f"{h}/name") for h in glob.glob("/sys/class/hwmon/hwmon*")}
        if not nombres & {"coretemp", "k10temp"}:
            self.skipTest("sin sensor de CPU conocido")
        self.assertRegex(texto, r"(?m)^(Package id \d+|Tdie|Tccd1|Tctl):\s+\+\d+\.\d+°C",
                         rompe("hypr/scripts/boot-healthcheck.sh"))


class Graficas(unittest.TestCase):
    def test_pci_de_las_gpu(self):
        gpus = [Path(d) for d in glob.glob("/sys/bus/pci/devices/*")
                if (leer_sistema(f"{d}/class") or "").startswith("0x03")]
        if not gpus:
            self.skipTest("sin GPU en el bus PCI")
        ficheros = ("ags/modulos/orion/services/estadisticasHardware.ts",
                    "hypr/scripts/temp-monitor.sh")
        for gpu in gpus:
            self.assertRegex(leer_sistema(gpu / "vendor") or "", r"^0x[0-9a-f]{4}$", rompe(*ficheros))
            self.assertIn(leer_sistema(gpu / "power/runtime_status"),
                          ("active", "suspended", "suspending", "resuming", "unsupported", "error"), rompe(*ficheros))
            self.assertTrue((gpu / "driver").is_symlink(), rompe(*ficheros))

    def test_atributos_de_uso_de_las_gpu_despiertas(self):
        ficheros = ("ags/modulos/orion/services/estadisticasHardware.ts",)
        vistas = 0
        for d in glob.glob("/sys/bus/pci/devices/*"):
            gpu = Path(d)
            if not (leer_sistema(gpu / "class") or "").startswith("0x03"):
                continue
            if leer_sistema(gpu / "power/runtime_status") not in ("active", "unsupported"):
                continue
            driver = (gpu / "driver").resolve().name
            tarjetas = glob.glob(f"{d}/drm/card*")
            if driver == "amdgpu":
                rutas = [gpu / "gpu_busy_percent", gpu / "mem_info_vram_total"]
            elif driver == "i915" and tarjetas:
                rutas = [Path(tarjetas[0], "gt/gt0/rc6_residency_ms"), Path(tarjetas[0], "gt_cur_freq_mhz")]
            elif driver == "xe":
                rutas = [gpu / "tile0/gt0/gtidle/idle_residency_ms", gpu / "tile0/gt0/freq0/cur_freq"]
            else:
                continue
            for ruta in rutas:
                vistas += 1
                self.assertRegex(leer_sistema(ruta) or "", r"^\d+$", f"{driver} ya no publica {ruta.name}. "
                                 + rompe(*ficheros))
        if not vistas:
            self.skipTest("sin GPU amdgpu/i915/xe despierta")


class Varios(unittest.TestCase):
    def test_tapa(self):
        tapas = glob.glob("/proc/acpi/button/lid/*/state")
        if not tapas:
            self.skipTest("sin tapa")
        self.assertRegex(leer_sistema(tapas[0]) or "", r"^state:\s+(open|closed)$",
                         rompe("hypr/gigishell/tapa.lua", "ags/servicios/energia/tapaPortatil.ts"))

    def test_bpf_lsm_para_la_proteccion_de_archivos(self):
        if not Path("/usr/local/bin/gigishell-guardian").exists():
            self.skipTest("guardian no instalado")
        ficheros = ("guardian/", "ags/servicios/seguridad/guardian.ts")
        self.assertIn("bpf", (leer_sistema("/sys/kernel/security/lsm") or "").split(","),
                      "el kernel arranca sin el LSM de BPF. " + rompe(*ficheros))
        self.assertTrue(Path("/sys/kernel/btf/vmlinux").exists(), "kernel sin BTF. " + rompe(*ficheros))

    def test_hibernacion_configurada_sigue_disponible(self):
        linea = leer_sistema("/proc/cmdline") or ""
        if not re.search(r"(^| )resume=", linea):
            self.skipTest("hibernación no configurada en la línea del kernel")
        self.assertIn("disk", (leer_sistema("/sys/power/state") or "").split(),
                      "el kernel ya no ofrece hibernar (lockdown, Secure Boot…). "
                      + rompe("system/hibernacion/", "ags/servicios/energia/hibernacion.ts"))

    def test_parametros_de_modulos_que_se_fijan(self):
        exigir("modinfo")
        for conf in sorted((RAIZ / "system/modprobe.d").glob("*.conf")):
            for modulo, resto in re.findall(r"(?m)^options\s+(\S+)\s+(.*)$", conf.read_text()):
                r = correr("modinfo", "-F", "parm", modulo)
                if r.returncode != 0 or not r.stdout:
                    continue  # módulo ausente en esta máquina
                conocidos = {l.split(":", 1)[0] for l in r.stdout.splitlines()}
                for parametro in (p.split("=", 1)[0] for p in resto.split()):
                    self.assertIn(parametro, conocidos,
                                  f"{modulo} ya no tiene {parametro}. {rompe(str(conf.relative_to(RAIZ)))}")


def tipos_de(argumentos):
    """`const struct path *path` → `struct path *`: sin nombre ni `const`, que no cambian la posición."""
    return tuple(re.sub(r"\bconst\b|\w+$", "", " ".join(a.split())).strip().replace("  ", " ")
                 for a in argumentos.split(","))


class HooksLsm(unittest.TestCase):
    def test_guardian_casa_con_los_argumentos_de_cada_kernel_instalado(self):
        """Por las cabeceras: avisa antes de reiniciar al kernel nuevo, y cubre el LTS si también está."""
        fuente = "guardian/src/bpf/guardian.bpf.c"
        cabeceras = glob.glob("/usr/lib/modules/*/build/include/linux/lsm_hook_defs.h")
        if not cabeceras:
            self.skipTest("sin cabeceras de ningún kernel")
        declarados = {}
        for hook, argumentos in re.findall(r'SEC\("lsm/(\w+)"\)\s*int BPF_PROG\(\w+,([^)]*)\)', leer(fuente)):
            declarados.setdefault(hook, set()).add(tipos_de(argumentos)[:-1])  # sin `ret`
        for cabecera in cabeceras:
            texto = Path(cabecera).read_text()
            for hook, programas in declarados.items():
                with self.subTest(kernel=cabecera.split("/")[4], hook=hook):
                    firma = re.search(rf"LSM_HOOK\(int, 0, {hook},([^)]*)\)", texto)
                    self.assertIsNotNone(firma, rompe(fuente))
                    self.assertIn(tipos_de(firma[1]), programas, rompe(fuente))

    def test_guardian_tiene_un_programa_para_la_firma_de_cada_hook(self):
        """Un argumento de más o de menos en el kernel y el verificador rechaza el programa entero: guardian no
        arranca, y solo se ve al encenderlo como root."""
        fuente = "guardian/src/bpf/guardian.bpf.c"
        declarados = {}
        for hook, argumentos in re.findall(r'SEC\("lsm/(\w+)"\)\s*int BPF_PROG\(\w+,([^)]*)\)', leer(fuente)):
            declarados.setdefault(hook, set()).add(argumentos.count(","))  # sin contar `ret`, el último
        self.assertTrue(declarados)
        exigir("bpftool")
        btf = salida("bpftool", "btf", "dump", "file", "/sys/kernel/btf/vmlinux")
        tipos = dict(re.findall(r"(?m)^\[(\d+)\] (.*(?:\n\t.*)*)", btf))
        for hook, cuantos in declarados.items():
            funcion = re.search(rf"(?m)^\[\d+\] FUNC 'bpf_lsm_{hook}' type_id=(\d+)", btf)
            self.assertIsNotNone(funcion, f"el kernel no tiene el hook {hook}. {rompe(fuente)}")
            del_kernel = int(re.search(r"vlen=(\d+)", tipos[funcion[1]])[1])
            self.assertIn(del_kernel, cuantos, f"{hook} tiene {del_kernel} argumentos en este kernel. {rompe(fuente)}")


if __name__ == "__main__":
    unittest.main()
