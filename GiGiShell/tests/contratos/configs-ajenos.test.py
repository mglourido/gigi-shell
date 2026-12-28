"""Las claves de los ficheros de configuración de hyprlock, hypridle, hyprtoolkit, SDDM y TLP siguen
existiendo en la versión instalada. Una clave retirada no suele dar error visible: el ajuste deja de
aplicarse (la pantalla de bloqueo cambia de aspecto, `before_sleep_cmd` no bloquea, TLP no limita)."""

import glob
import re
import unittest
from pathlib import Path

from comun import RAIZ, exigir, leer, rompe, salida

TLP_POR_DEFECTO = Path("/usr/share/tlp/defaults.conf")


def claves_hyprlang(rel):
    return set(re.findall(r"(?m)^[ \t]*([A-Za-z][\w:.]*)[ \t]*=", leer(rel)))


class Hyprlang(unittest.TestCase):
    """hyprlock no sabe validar un config sin bloquear la pantalla, así que se buscan las claves en
    el binario. Solo las compuestas (con `_`): las de una palabra aparecen en cualquier programa."""

    def comprobar(self, configs, *binarios):
        rutas = [Path(p) for b in binarios for p in glob.glob(b)]
        if not rutas:
            self.skipTest(f"no instalado: {binarios[0]}")
        contenido = b"".join(p.read_bytes() for p in rutas)
        total = 0
        for config in configs:
            for clave in claves_hyprlang(config):
                if "_" not in clave:
                    continue
                total += 1
                with self.subTest(fichero=config, clave=clave):
                    self.assertTrue(clave.encode() in contenido,
                                    f"{rutas[0].name} ya no conoce `{clave}`. {rompe(config)}")
        self.assertGreater(total, 1, "ya no se leen claves: actualiza el test")

    def test_hyprlock(self):
        self.comprobar(("hypr/hyprlock.conf", "hypr/hyprlock-tiempo.conf"), "/usr/bin/hyprlock")

    def test_hypridle(self):
        self.comprobar(("hypr/hypridle.conf",), "/usr/bin/hypridle")

    def test_hyprtoolkit(self):
        self.comprobar(("hypr/hyprtoolkit.conf",), "/usr/lib/libhyprtoolkit.so")


def secciones(texto):
    """{sección: {claves}} de un INI, sin configparser (las de ejemplo repiten secciones)."""
    hay, actual = {}, None
    for linea in texto.splitlines():
        linea = linea.strip()
        if m := re.fullmatch(r"\[(\w+)\]", linea):
            actual = hay.setdefault(m[1], set())
        elif actual is not None and (m := re.match(r"(\w+)\s*=", linea)):
            actual.add(m[1])
    return hay


class Sddm(unittest.TestCase):
    def test_las_claves_de_la_plantilla(self):
        exigir("sddm")
        plantilla = "system/sddm/zz-gigishell.conf.in"
        conocidas = secciones(salida("sddm", "--example-config", rompera=(plantilla,)))
        usadas = secciones(leer(plantilla))
        self.assertTrue(usadas)
        for seccion, claves in usadas.items():
            self.assertEqual(sorted(claves - conocidas.get(seccion, set())), [],
                             f"SDDM ya no conoce claves de [{seccion}]. {rompe(plantilla)}")


class Tlp(unittest.TestCase):
    def test_las_claves_de_los_perfiles(self):
        if not TLP_POR_DEFECTO.is_file():
            self.skipTest("TLP sin instalar")
        conocidas = set(re.findall(r"(?m)^#?([A-Z][A-Z0-9_]+)=", TLP_POR_DEFECTO.read_text()))
        # Los ajustes sin valor intrínseco, como CPU_MAX_PERF, solo se ven
        # donde los lee el TLP instalado. No se usa /etc/tlp.conf, que puede
        # haberse reemplazado ya por uno de los perfiles que se comprueban.
        carpeta = TLP_POR_DEFECTO.parent
        for ruta in (carpeta / "tlp-func-base", *carpeta.glob("func.d/*")):
            if ruta.is_file():
                conocidas.update(re.findall(r"\$\{?([A-Z][A-Z0-9_]+)\b", ruta.read_text()))
        # TLP convierte los nombres antiguos al leerlos según su tabla de alias.
        renombradas = carpeta / "rename.conf"
        if renombradas.is_file():
            conocidas.update(re.findall(r"(?m)^([A-Z][A-Z0-9_]+)[ \t]+[A-Z][A-Z0-9_]+[ \t]*$",
                                        renombradas.read_text()))
        for perfil in ("system/tlp/normal.conf", "system/tlp/ahorro.conf"):
            usadas = set(re.findall(r"(?m)^([A-Z][A-Z0-9_]+)=", leer(perfil)))
            self.assertTrue(usadas)
            self.assertEqual(sorted(usadas - conocidas), [], "TLP ya no tiene esas claves. " + rompe(perfil))


class Modulos(unittest.TestCase):
    def test_los_modulos_que_se_cargan_al_arrancar_existen(self):
        exigir("modinfo")
        if not Path("/lib/modules").is_dir():
            self.skipTest("sin árbol de módulos")
        fichero = "system/modules-load.d/i2c-dev.conf"
        for modulo in re.findall(r"(?m)^([\w-]+)$", leer(fichero)):
            salida("modinfo", "-n", modulo, rompera=(fichero,))


if __name__ == "__main__":
    unittest.main()
