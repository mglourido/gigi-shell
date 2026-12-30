#!/usr/bin/env python3
"""Lo que el shell llama está declarado en `install.sh` y sigue instalado. Aquí muchas cosas llegan
como dependencia de otra: si nadie las declara, funcionan hasta que una limpieza de huérfanos o un
paquete actualizado se las lleva (pasó con Pillow) y en una instalación limpia pueden no estar."""

import ast
import glob
import importlib.util
import os
import re
import shutil
import sys
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, leer, rompe

# Se usan solo si ya están: el código comprueba antes y el instalador no los pone a propósito.
OPCIONALES = {
    "btrfs": "solo con raíz btrfs", "snapper": "solo si hay instantáneas", "grub-mkconfig": "solo con GRUB",
    "mkinitcpio": "solo donde genera el initramfs", "steam": "desinstalar un juego de Steam",
    "wine": "abrir un .exe no fiable", "paru": "lo pide o instala el propio instalador",
    "yay": "lo pide o instala el propio instalador", "tlp": "solo en portátiles", "nvidia-smi": "solo con NVIDIA",
    "java": "abrir un .jar desde Orion", "dpkg-query": "otra distribución", "rpm": "otra distribución", "geoclue": "es un servicio, no una orden",
    # Palabras de un mensaje o de awk que coinciden con un ejecutable de LLVM.
    "count": "no es una orden", "not": "no es una orden",
}
# Módulos que viven en un venv propio (pip), no en el sistema.
EN_VENV = {"mediapipe", "cv2", "numpy", "onnxruntime"}


def sin_comentarios(texto, marcas):
    return "\n".join(l for l in texto.splitlines() if not l.lstrip().startswith(marcas))


def declarados(grupo="official"):
    texto = leer("install.sh")
    cuerpo = texto[texto.index("install_packages() {"):texto.index('paquetes_instalar "${official[@]}"')]
    cuerpo = "\n".join(l.split("#")[0] for l in cuerpo.splitlines())
    nombres = set()
    for lista in re.findall(rf"\b{grupo}\+?=\((.*?)\)", cuerpo, re.S):
        nombres.update(re.findall(r'(?<![\w$"{-])[a-z0-9][a-z0-9+._-]*', lista))
    return nombres


def instalados():
    """(dependencias de cada paquete, quién provee cada nombre)."""
    r = correr("env", "LC_ALL=C", "pacman", "-Qi", limite=120)
    deps, proveen = {}, {}
    sin_version = lambda s: re.split(r"[<>=]", s)[0]
    for bloque in r.stdout.split("\n\n"):
        campos, clave = {}, None
        for linea in bloque.splitlines():
            if linea and not linea[0].isspace():
                clave, _, valor = linea.partition(":")
                clave = clave.strip()
                campos[clave] = valor.strip()
            elif clave:
                campos[clave] += " " + linea.strip()
        nombre = campos.get("Name")
        if not nombre:
            continue
        lista = lambda c: [sin_version(x) for x in campos.get(c, "").split() if x != "None"]
        deps[nombre] = lista("Depends On")
        for p in [nombre, *lista("Provides")]:
            proveen.setdefault(p, set()).add(nombre)
    return deps, proveen


def cierre(semillas, deps, proveen):
    vistos, pendientes = set(), list(semillas)
    while pendientes:
        for paquete in proveen.get(pendientes.pop(), ()):
            if paquete not in vistos:
                vistos.add(paquete)
                pendientes += deps[paquete]
    return vistos


def fuentes_ags():
    for patron in ("ags/**/*.ts", "ags/**/*.tsx"):
        for f in RAIZ.glob(patron):
            if "@girs" not in f.parts:
                yield str(f.relative_to(RAIZ)), sin_comentarios(f.read_text(), ("//", "*", "/*"))


def guiones():
    for patron in ("hypr/scripts/**/*.sh", "inicializador/*.sh", "ags/scripts/*.sh", "system/**/*.sh"):
        for f in RAIZ.glob(patron):
            yield str(f.relative_to(RAIZ)), sin_comentarios(f.read_text(), "#")


def del_config():
    """Las órdenes de atajos, arranque e hypridle, con la misma lectura que `ordenes.test.py`."""
    spec = importlib.util.spec_from_file_location("ordenes", Path(__file__).with_name("ordenes.test.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    for orden, fichero in m.del_config():
        for programa in m.programas(orden):
            yield programa, fichero


def seguros():
    """(programa, fichero) de las llamadas en las que la palabra es un programa sin ninguna duda."""
    for fichero, texto in fuentes_ags():
        for patron in (r"(?:execAsync|ejecutar|subprocess|Gio\.Subprocess\.new)\(\s*\[\s*[\"'`]([\w.-]+)[\"'`]",
                       r"find_program_in_path\(\s*[\"'`]([\w.-]+)[\"'`]", r"command -v ([a-z][\w.-]+)",
                       r"\bkitty [^\"'`\n]*? -e ([a-z][\w.-]+)"):  # lo que se abre dentro de una terminal
            for programa in re.findall(patron, texto):
                yield programa, fichero


def en_cadenas():
    """Las órdenes que AGS escribe dentro de una línea de shell (`bash -c "…"`)."""
    orden = (r"(?:^|[;&|(\"'`{]|\$\(|\bthen\b|\bdo\b|\belse\b|\bif\b|\bexec\b|command -v)[ \t]*([a-z][\w.-]+)"
             r"(?![ \t]*=)(?=[ \t;)|&\"'`]|$)")
    for fichero, texto in fuentes_ags():
        for dobles, invertidas in re.findall(r'"((?:[^"\\\n]|\\.)*)"|`([^`]*)`', texto):
            cadena = dobles or invertidas
            if " " in cadena:
                for programa in re.findall(orden, cadena, re.M):
                    yield programa, fichero


def probables():
    """Además, cualquier palabra en posición de orden de un script que resulte ser un ejecutable."""
    orden = (r"(?:^|[;&|({]|\$\(|\bthen\b|\bdo\b|\belse\b|\bif\b|\bexec\b|command -v|\bsetsid(?: -f)?|"
             r"\btimeout(?: -k \S+)? \S+|\bxargs(?: -\S+)*)[ \t]*([a-z][\w.-]+)(?=[ \t;)|&]|$)")
    for fichero, texto in guiones():
        for programa in re.findall(orden, texto, re.M):
            yield programa, fichero


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        exigir("pacman")
        cls.deps, cls.proveen = instalados()
        cls.declarado = cierre(declarados() | {"base", "base-devel"}, cls.deps, cls.proveen)

    def duenos(self, rutas):
        r = correr("env", "LC_ALL=C", "pacman", "-Qqo", *rutas, limite=60)
        return set(r.stdout.split())


class Declarados(Base):
    def test_se_sigue_leyendo_la_lista_del_instalador(self):
        for seguro in ("hyprland", "aylurs-gtk-shell-git", "jq", "python-pillow", "sddm"):
            self.assertIn(seguro, declarados(), "install.sh cambió de forma y este contrato no lo ve")
        self.assertGreater(len(declarados()), 100)

    def test_cada_programa_que_se_llama_viene_de_un_paquete_declarado(self):
        programas = {}
        for programa, fichero in [*seguros(), *probables(), *en_cadenas(), *del_config()]:
            programas.setdefault(programa, set()).add(fichero)
        rutas = {}
        for programa, ficheros in programas.items():
            ruta = shutil.which(programa)
            # Lo de /usr/local y $HOME no es de pacman: lo instala el propio shell.
            if ruta and ruta.startswith(("/usr/bin/", "/usr/sbin/", "/bin/", "/sbin/")) and programa not in OPCIONALES:
                rutas[os.path.realpath(ruta)] = (programa, ficheros)
        self.assertGreater(len(rutas), 60, "la búsqueda dejó de ver las órdenes")
        r = correr("env", "LC_ALL=C", "pacman", "-Qo", *rutas, limite=60)
        vistos = 0
        for ruta, paquete in re.findall(r"^(\S+) is owned by (\S+) ", r.stdout, re.M):
            vistos += 1
            programa, ficheros = rutas.get(ruta, (ruta, ()))
            with self.subTest(programa=programa):
                self.assertTrue(paquete in self.declarado,
                              f"`{programa}` es de {paquete}, que install.sh no pide. {rompe(*sorted(ficheros)[:4])}")
        self.assertGreater(vistos, 60, "pacman -Qo cambió de formato")

    def test_lo_que_se_llama_sin_duda_sigue_instalado(self):
        for programa, fichero in sorted(set(seguros())):
            if programa in OPCIONALES or programa.startswith("gigishell-"):
                continue
            with self.subTest(programa=programa, de=fichero):
                self.assertIsNotNone(shutil.which(programa),
                                     f"falta `{programa}` (bash ~/GiGiShell/install.sh). {rompe(fichero)}")

    def test_lo_que_solo_usan_los_contratos_esta_declarado_e_instalado(self):
        # `_jaula_hyprland.py` lo llama para ver el bus del sistema en solo lectura; no lo llama el shell,
        # así que no lo cubre la prueba de arriba.
        self.assertIn("xdg-dbus-proxy", declarados("paquetes_desarrollo"),
                      "install.sh no lo instala a quien desarrolla")
        self.assertTrue(shutil.which("xdg-dbus-proxy"), "falta xdg-dbus-proxy (install.sh, con desarrollo)")

    def test_cada_modulo_de_python_viene_de_un_paquete_declarado(self):
        locales = {f.stem for f in RAIZ.glob("**/*.py") if "target" not in f.parts}
        usados = {}
        for patron in ("hypr/scripts/**/*.py", "ags/scripts/*.py", "transicion-fondo/*.py"):
            for f in RAIZ.glob(patron):
                for nodo in ast.walk(ast.parse(f.read_text())):
                    nombres = ([a.name for a in nodo.names] if isinstance(nodo, ast.Import)
                               else [nodo.module] if isinstance(nodo, ast.ImportFrom) and nodo.module else [])
                    for nombre in (n.split(".")[0] for n in nombres):
                        if nombre not in sys.stdlib_module_names and nombre not in locales | EN_VENV:
                            usados.setdefault(nombre, set()).add(str(f.relative_to(RAIZ)))
        self.assertIn("PIL", usados)
        for modulo, ficheros in usados.items():
            with self.subTest(modulo):
                spec = importlib.util.find_spec(modulo)
                self.assertIsNotNone(spec, f"falta el módulo de Python {modulo}. {rompe(*sorted(ficheros))}")
                self.assertTrue(self.duenos([spec.origin]) & self.declarado,
                                f"{modulo} no viene de ningún paquete que install.sh pida")

    def test_cada_libreria_gi_viene_de_un_paquete_declarado(self):
        usadas = {}
        for fichero, texto in fuentes_ags():
            for nombre in re.findall(r"[\"']gi://([A-Za-z0-9]+)", texto):
                usadas.setdefault(nombre, set()).add(fichero)
        self.assertGreater(len(usadas), 15)
        for nombre, ficheros in usadas.items():
            with self.subTest(nombre):
                typelibs = (glob.glob(f"/usr/lib/girepository-1.0/{nombre}-[0-9]*.typelib")
                            + glob.glob(f"/usr/lib/*/girepository-1.0/{nombre}-[0-9]*.typelib"))
                self.assertTrue(typelibs, f"no está la librería {nombre}. {rompe(*sorted(ficheros)[:3])}")
                self.assertTrue(self.duenos(typelibs) & self.declarado,
                                f"{nombre} no viene de ningún paquete que install.sh pida")


if __name__ == "__main__":
    unittest.main()
