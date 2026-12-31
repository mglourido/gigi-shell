#!/usr/bin/env python3
"""Lo que has elegido en Ajustes sigue existiendo en este equipo: teclado, idioma, puntero,
terminal, apps predeterminadas y apps al inicio. Tus JSON solo se LEEN. Si un paquete se desinstala
o cambia de nombre, ninguno de estos ajustes avisa: se aplica otra cosa o nada."""

import configparser
import json
import os
import re
import shlex
import shutil
import unittest
from pathlib import Path

from comun import correr, exigir, leer, rompe, salida

CASA = Path(os.path.expanduser("~"))
CONFIG = Path(os.environ.get("XDG_CONFIG_HOME") or CASA / ".config")
DATOS = [Path(os.environ.get("XDG_DATA_HOME") or CASA / ".local/share"), CASA / ".icons",
         *(Path(d) for d in (os.environ.get("XDG_DATA_DIRS") or "/usr/local/share:/usr/share").split(":") if d)]


def tuyo(nombre):
    try:
        datos = json.loads((CONFIG / "gigishell" / nombre).read_text())
    except (OSError, ValueError):
        return {}
    return datos if isinstance(datos, dict) else {}


def ofrecidas():
    """(distribución, variante) de cada combinación que Ajustes deja elegir."""
    tsx = leer("ags/modulos/ajustes/dispositivos/SeccionDispositivos.tsx")
    fila = re.search(r'setting="kbLayout".*', tsx).group(0)
    distribuciones = re.findall(r'value: "([a-z]+)"', fila)
    ts = leer("ags/servicios/dispositivos/configuracion.ts")
    tabla = ts[ts.index("VARIANTES_POR_DISTRIBUCION"):ts.index("export function varianteValida")]
    variantes = {d: re.findall(r'"([\w-]+)"', v) for d, v in re.findall(r"^\s*(\w+): \[(.*?)\]", tabla, re.M)}
    return [(d, v) for d in distribuciones for v in ["", *variantes.get(d, [])]]


class Teclado(unittest.TestCase):
    def compila(self, distribucion, variante):
        orden = ["xkbcli", "compile-keymap", "--layout", distribucion]
        return correr(*orden, *(["--variant", variante] if variante else [])).returncode == 0

    def test_cada_distribucion_y_variante_que_se_ofrece_compila(self):
        exigir("xkbcli")
        combinaciones = ofrecidas()
        self.assertGreater(len(combinaciones), 12, "no se lee lo que ofrece Ajustes")
        fallan = [f"{d} {v}" for d, v in combinaciones if not self.compila(d, v)]
        self.assertEqual(fallan, [], "xkeyboard-config ya no las tiene: Hyprland las rechaza y deja un aviso "
                         "en pantalla. " + rompe("ags/servicios/dispositivos/configuracion.ts"))

    def test_la_tuya_compila(self):
        exigir("xkbcli")
        elegido = tuyo("devices.json")
        if not elegido.get("kbLayout"):
            self.skipTest("sin distribución elegida")
        self.assertTrue(self.compila(elegido["kbLayout"], elegido.get("kbVariant", "")),
                        "la distribución guardada en devices.json ya no existe")


class Idioma(unittest.TestCase):
    def test_los_locales_que_se_aplican_estan_generados(self):
        exigir("locale")
        normal = lambda s: s.strip().lower().replace("utf-8", "utf8")
        generados = {normal(l) for l in salida("locale", "-a").splitlines()}
        fijados = dict(re.findall(r'^hl\.env\("(LC_\w+|LANG)", "([^"]+)"\)', leer("hypr/gigishell/env.lua"), re.M))
        if tuyo("datetime.json").get("locale"):
            fijados["idioma de Ajustes"] = tuyo("datetime.json")["locale"]
        for clave, valor in fijados.items():
            with self.subTest(clave, locale=valor):
                self.assertIn(normal(valor), generados,
                              f"{valor} no está generado (/etc/locale.gen y locale-gen): las apps caen a inglés")


class Puntero(unittest.TestCase):
    def test_el_tema_elegido_sigue_teniendo_su_mitad_hyprcursor(self):
        tema = tuyo("devices.json").get("temaCursor")
        if not tema:
            self.skipTest("sin tema de puntero elegido")
        self.assertTrue(any((d / "icons" / tema / "manifest.hl").is_file() or (d / tema / "manifest.hl").is_file()
                            for d in DATOS),
                        "sin manifest.hl, Hyprland dibuja el primer tema que encuentre, sin avisar. "
                        + rompe("hypr/gigishell/dispositivos.lua"))


def programa_de(comando):
    """El programa que lanza una línea de `.desktop` o escrita a mano, saltando `env X=1`."""
    palabras = shlex.split(comando)
    while palabras and (palabras[0] in ("env", "exec", "setsid") or re.match(r"\w+=", palabras[0])
                        or palabras[0].startswith("-")):
        palabras.pop(0)
    return palabras[0] if palabras else ""


class Aplicaciones(unittest.TestCase):
    def test_las_apps_al_inicio_se_pueden_lanzar(self):
        apps = [a for a in tuyo("apps-inicio.json").get("apps", []) if a.get("activo") is not False]
        if not apps:
            self.skipTest("sin apps al inicio")
        for app in apps:
            with self.subTest(app.get("nombre")):
                programa = os.path.expanduser(programa_de(app.get("comando", "")))
                self.assertTrue(shutil.which(programa), f"no existe `{programa}`: no se abrirá al entrar")

    def test_el_terminal_elegido_sigue_instalado(self):
        comando = (tuyo("apps-predeterminadas.json").get("terminal") or {}).get("comando")
        if not comando:
            self.skipTest("terminal sin elegir (kitty)")
        self.assertTrue(shutil.which(programa_de(comando)),
                        "SUPER+Q abriría kitty en su lugar. " + rompe("hypr/scripts/abrir-terminal.sh"))

    def test_las_predeterminadas_apuntan_a_apps_instaladas(self):
        ini = configparser.ConfigParser(strict=False, interpolation=None, delimiters=("=",))
        ini.optionxform = str
        try:
            ini.read_string((CONFIG / "mimeapps.list").read_text())
        except OSError:
            self.skipTest("sin elecciones propias")
        ts = leer("ags/servicios/aplicaciones/appsPredeterminadas.ts")
        categorias = ts[ts.index("export const CATEGORIAS"):]
        mimes = set(re.findall(r'"([a-z0-9-]+/[\w.+-]+)"', categorias[:categorias.index("\n]\n")]))
        self.assertIn("inode/directory", mimes, "no se leen las categorías de Ajustes")
        for tipo, apps in ini.items("Default Applications") if ini.has_section("Default Applications") else []:
            if tipo not in mimes:
                continue
            with self.subTest(tipo):
                nombres = [a for a in apps.split(";") if a]
                self.assertTrue(any((d / "applications" / a).exists() for d in DATOS for a in nombres),
                                f"{nombres} ya no está instalada: se abre con otra sin avisar")


if __name__ == "__main__":
    unittest.main()
