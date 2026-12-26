"""Fuentes, iconos, sonidos, temas y servicios que el shell nombra: existen en este equipo.

Cuando falta uno no hay error: sale un cuadrado en lugar del icono, un botón vacío o un aviso mudo.
Son comprobaciones de existencia, en solo lectura."""

import configparser
import os
import re
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe, salida

FUENTE_GLIFOS = "MesloLGS Nerd Font"


def datos():
    """Carpetas de datos XDG, en orden de preferencia."""
    propia = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    sistema = os.environ.get("XDG_DATA_DIRS") or "/usr/local/share:/usr/share"
    return [Path(d) for d in [propia, *sistema.split(":"), "/usr/share"] if d]


def fuentes_del_shell():
    """{fichero: texto} del código que pinta: AGS, Hyprland y rofi."""
    patrones = ("ags/**/*.ts", "ags/**/*.tsx", "ags/**/*.scss", "ags/textos/**/*.json", "ags/config/*.json",
                "hypr/**/*.sh", "hypr/**/*.lua", "hypr/**/*.conf", "rofi/*.rasi")
    return {f: f.read_text(errors="replace") for p in patrones for f in RAIZ.glob(p)
            if "node_modules" not in f.parts and "@girs" not in f.parts}


class Fuentes(unittest.TestCase):
    def test_los_glifos_estan_en_la_fuente_de_iconos(self):
        exigir("fc-list")
        ficheros = salida("fc-list", f"{FUENTE_GLIFOS}:style=Regular", "file", "charset").strip()
        self.assertTrue(ficheros, f"no está instalada «{FUENTE_GLIFOS}»: todos los iconos saldrían como cuadrados. "
                        + rompe("ags/estilos/_colores.scss"))
        rangos = []
        for bloque in re.findall(r"charset=([0-9a-f \-]+)", ficheros):
            for tramo in bloque.split():
                ini, _, fin = tramo.partition("-")
                rangos.append((int(ini, 16), int(fin or ini, 16)))
        usados = {}
        for fichero, texto in fuentes_del_shell().items():
            for c in texto:
                punto = ord(c)
                if 0xE000 <= punto <= 0xF8FF or 0xF0000 <= punto <= 0x10FFFD:  # uso privado: iconos
                    usados.setdefault(punto, fichero)
        self.assertGreater(len(usados), 100, "ya no se encuentran los glifos: actualiza la búsqueda")
        faltan = {f"U+{p:04X}": str(f.relative_to(RAIZ)) for p, f in sorted(usados.items())
                  if not any(a <= p <= b for a, b in rangos)}
        self.assertEqual(faltan, {}, f"glifos que «{FUENTE_GLIFOS}» ya no dibuja")

    def test_las_familias_que_pide_el_shell(self):
        exigir("fc-list")
        familias = {n.strip() for l in salida("fc-list", ":", "family").splitlines() for n in l.split(",")}
        pedidas = {re.search(r'\$font-icon:\s*"([^"]+)"', leer("ags/estilos/_colores.scss"))[1]:
                   "ags/estilos/_colores.scss"}
        for nombre in re.findall(r'font:\s*"(.+?) \d+"', leer("rofi/emoji-grid.rasi")):
            pedidas[nombre] = "rofi/emoji-grid.rasi"
        for nombre in re.findall(r'(?m)^(?:fixed|general)="([^",]+),', leer("qt6ct/qt6ct.conf")):
            pedidas[nombre] = "qt6ct/qt6ct.conf"
        for nombre, fichero in pedidas.items():
            self.assertIn(nombre, familias, f"fuente no instalada: {nombre}. {rompe(fichero)}")


class Iconos(unittest.TestCase):
    TEMA = "Tela-circle-grey"

    def carpetas_de(self, tema):
        return [d / "icons" / tema for d in datos() if (d / "icons" / tema / "index.theme").is_file()]

    def cadena(self):
        """El tema del shell, los que hereda y los de respaldo de GTK."""
        pendientes, vistos = [self.TEMA, "Adwaita", "hicolor"], []
        while pendientes:
            tema = pendientes.pop(0)
            if tema in vistos:
                continue
            vistos.append(tema)
            for carpeta in self.carpetas_de(tema)[:1]:
                ini = configparser.ConfigParser(interpolation=None, strict=False)
                ini.read(carpeta / "index.theme")
                pendientes += [t for t in ini.get("Icon Theme", "Inherits", fallback="").split(",") if t]
        return [c for t in vistos for c in self.carpetas_de(t)]

    def test_el_tema_que_fijan_el_arranque_y_qt_esta_instalado(self):
        ficheros = ("hypr/gigishell/autostart.lua", "qt6ct/qt6ct.conf", "kdeglobals")
        for f in ficheros:
            self.assertIn(self.TEMA, leer(f), f"{f} ya usa otro tema: actualiza el test")
        self.assertTrue(self.carpetas_de(self.TEMA), f"falta el tema de iconos {self.TEMA}. {rompe(*ficheros)}")

    def test_los_iconos_simbolicos_que_nombra_ags_se_resuelven(self):
        if not self.carpetas_de("Adwaita") and not self.carpetas_de(self.TEMA):
            self.skipTest("sin temas de iconos")
        usados = {}
        for fichero, texto in fuentes_del_shell().items():
            if fichero.suffix in (".ts", ".tsx"):
                for nombre in re.findall(r"""["'`]([a-z0-9][a-z0-9-]+-symbolic)["'`]""", texto):
                    usados.setdefault(nombre, fichero)
        self.assertGreater(len(usados), 15, "ya no se encuentran los nombres de icono: actualiza la búsqueda")
        hay = {f.rsplit(".", 1)[0] for c in self.cadena() for _, _, fs in os.walk(c) for f in fs}
        faltan = {n: str(f.relative_to(RAIZ)) for n, f in usados.items() if n not in hay}
        self.assertEqual(faltan, {}, "iconos que ningún tema de la cadena tiene: el botón sale vacío")

    def test_las_apps_estilo_de_qt(self):
        ficheros = ("qt6ct/qt6ct.conf",)
        ruta = re.search(r"(?m)^color_scheme_path=(.+)$", leer(ficheros[0]))[1]
        if not Path("/usr/share/qt6ct").is_dir():
            self.skipTest("sin qt6ct")
        self.assertTrue(Path(ruta).is_file(), f"qt6ct ya no trae {ruta}. {rompe(*ficheros)}")


class Sonidos(unittest.TestCase):
    def test_los_nombres_de_sonido_existen_en_el_tema_y_en_el_repo(self):
        nombres = dict.fromkeys(re.findall(r'export const SONIDO_\w+ = "([^"]+)"',
                                           leer("ags/modulos/notificaciones/sonido/decision.ts")),
                                "ags/modulos/notificaciones/sonido/decision.ts")
        aviso = re.search(r'const SONIDO_AVISO = "([^"]+)"', leer("ags/modulos/calendario/avisos.ts"))
        nombres[aviso[1]] = "ags/modulos/calendario/avisos.ts"
        self.assertGreaterEqual(len(nombres), 3)
        temas = [d / "sounds" for d in datos() if (d / "sounds").is_dir()]
        if not temas:
            self.skipTest("sin temas de sonido")
        for nombre, fichero in nombres.items():
            with self.subTest(sonido=nombre):
                self.assertTrue(any(True for t in temas for _ in t.rglob(f"{nombre}.*")),
                                f"«{nombre}» no está en ningún tema: el aviso saldría mudo. {rompe(fichero)}")
                self.assertTrue(list((RAIZ / "audio").glob(f"{nombre}.*")), rompe(fichero, "audio/"))


class Servicios(unittest.TestCase):
    def test_los_programas_que_el_arranque_lanza_por_ruta(self):
        rutas = re.findall(r"(?<![\w$~.])(/usr/(?:lib|share|bin|libexec)/[\w./+-]+)",
                           leer("hypr/gigishell/autostart.lua"))
        self.assertIn("/usr/lib/hyprpolkitagent/hyprpolkitagent", rutas, "el test ya no encuentra el agente polkit")
        for ruta in set(rutas):
            self.assertTrue(os.path.exists(ruta), f"no existe {ruta}. {rompe('hypr/gigishell/autostart.lua')}")

    def test_squeekboard_crea_la_capa_que_reconoce_el_config(self):
        exigir("squeekboard")
        ficheros = ("hypr/gigishell/reglas.lua", "ags/servicios/dispositivos/tecladoVirtual.ts")
        self.assertIn('namespace = "osk"', leer(ficheros[0]), "cambió la regla de la capa del teclado: actualiza el test")
        ruta = salida("sh", "-c", "command -v squeekboard").strip()
        self.assertIn(b"\0osk\0", Path(ruta).read_bytes(),
                      "squeekboard ya no llama «osk» a su capa. " + rompe(*ficheros))

    def nombres_del_bus(self):
        """{nombre: pid} del bus de sesión, incluidos los que solo son activables («-»)."""
        if not os.environ.get("DBUS_SESSION_BUS_ADDRESS"):
            self.skipTest("sin bus de sesión")
        exigir("busctl")
        texto = salida("busctl", "--user", "list", "--no-legend")
        return {c[0]: c[1] for c in (l.split() for l in texto.splitlines()) if len(c) > 1}

    def test_el_gestor_de_archivos_se_activa_por_dbus(self):
        exigir("dolphin")
        self.assertTrue("org.freedesktop.FileManager1" in self.nombres_del_bus(),
                        "«mostrar en carpeta» ya no tiene quien lo atienda. " + rompe("ags/utilidades/mostrarUbicacion.ts"))

    def test_las_notificaciones_tienen_respaldo_registrado(self):
        servicio = Path(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"),
                        "dbus-1/services/org.freedesktop.Notifications.service")
        if not servicio.is_file():
            self.skipTest("respaldo de notificaciones sin instalar")
        ini = configparser.ConfigParser(interpolation=None)
        ini.read(servicio)
        self.assertEqual(ini["D-BUS Service"]["Name"], "org.freedesktop.Notifications")
        ejecutable = ini["D-BUS Service"]["Exec"]
        self.assertTrue(os.access(ejecutable, os.X_OK),
                        "el .service apunta a un binario que no está. " + rompe("notif-respaldo/instalar.sh"))

    def test_con_ags_en_marcha_su_nombre_y_el_de_las_notificaciones(self):
        duenos = self.nombres_del_bus()
        if correr("pgrep", "-f", r"ags\.js$").returncode != 0:
            self.skipTest("AGS no está en marcha")
        # notif-respaldo se retira (o no arranca) mirando este nombre exacto.
        self.assertTrue("io.Astal.ags" in duenos,
                        "AGS ya no se registra como io.Astal.ags. " + rompe("notif-respaldo/src/main.rs"))
        self.assertEqual(duenos.get("org.freedesktop.Notifications"), duenos["io.Astal.ags"],
                         "las notificaciones las tiene otro demonio, no AGS. " + rompe("ags/modulos/notificaciones/"))


if __name__ == "__main__":
    unittest.main()
