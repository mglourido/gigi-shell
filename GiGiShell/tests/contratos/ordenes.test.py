#!/usr/bin/env python3
"""Todo lo que la sesión lanza sigue estando: atajos, arranque, hypridle y hyprlock. Un programa que
un paquete renombra o un script movido o sin permiso de ejecución no dan ningún error: el atajo o el
monitor simplemente no hacen nada."""

import os
import re
import shutil
import unittest

from comun import RAIZ, exigir, leer, rompe, salida

# La config entera sobre el compositor de mentira: las órdenes salen ya compuestas.
VOLCAR = r"""
local T = dofile(arg[1] .. "/tests/hypr/gigishell/_hl.lua")
local m = T.nuevo()
m.gigi("gpu-perfil", "integrada\n")
dofile(T.RAIZ .. "/hypr/hyprland.lua")
m.emitir("hyprland.start")
m.vencer()
local function dar(o)
  o = o:gsub((T.RAIZ .. "/hypr/"):gsub("%p", "%%%0"), "~/.config/hypr/")
  io.write((o:gsub(m.hogar:gsub("%p", "%%%0"), "~")), "\0")
end
for _, o in ipairs(m.ordenes) do dar(o) end
for _, b in ipairs(m.binds) do
  if type(b.accion) == "table" and b.accion.nombre == "exec_cmd" then dar(b.accion.arg) end
end
T.fin()
"""

EN_REPO = {"~/.config/hypr/": "hypr/", "~/.config/inicializador/": "inicializador/", "~/.config/ags/": "ags/"}


def del_config():
    """(orden, fichero del que sale)."""
    ordenes = [(o, "hypr/gigishell/") for o in salida("lua", "-e", f"arg={{'{RAIZ}'}}\n{VOLCAR}").split("\0")[:-1]]
    for conf in ("hypr/hypridle.conf", "hypr/hyprlock.conf", "hypr/hyprlock-tiempo.conf"):
        for clave, valor in re.findall(r"^[ \t]*(lock_cmd|before_sleep_cmd|after_sleep_cmd|on-timeout|on-resume|"
                                       r"reload_cmd|text = cmd\[[^\]]*\]|\$\w+)[ \t]*=?[ \t]*(.+)$", leer(conf), re.M):
            if not clave.startswith("$") and not valor.startswith("$"):
                ordenes.append((valor.replace(
                    "${GIGISHELL_HYPR_DIR:-${XDG_CONFIG_HOME:-${HOME}/.config}/hypr}", "~/.config/hypr"
                ), conf))
            elif clave.startswith("$IDLE_") and valor.startswith("loginctl "):
                ordenes.append((valor, conf))
    return ordenes


def programas(orden):
    """La primera palabra de cada tramo de una línea de shell, saltando `exec` y `timeout N`."""
    for tramo in re.split(r"\|\||&&|;|\||\$\(", orden):
        palabras = tramo.split()
        while palabras and (palabras[0] == "exec" or palabras[0].isdigit() or palabras[0] == "timeout"):
            palabras.pop(0)
        programa = palabras[0].strip("\"'").rstrip(")") if palabras else ""
        if re.fullmatch(r"[~\w./+-]+", programa):
            yield programa


class Ordenes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        exigir("lua")
        cls.ordenes = del_config()

    def test_se_ven_las_ordenes(self):
        todas = "\n".join(o for o, _ in self.ordenes)
        for seguro in ("wpctl set-volume", "usb-monitor.sh", "fondo-bloqueo.py"):
            self.assertIn(seguro, todas, "el test ya no ve parte de las órdenes")
        self.assertRegex(todas, r"idle-action\.sh[\"']? suspend\b")

    def test_cada_programa_y_script_lanzado_existe(self):
        for orden, fichero in self.ordenes:
            for programa in programas(orden):
                with self.subTest(programa=programa, de=fichero):
                    if programa.startswith("~/.local/bin/gigishell-"):
                        crate = programa.rsplit("gigishell-", 1)[1]
                        self.assertTrue((RAIZ / crate / "instalar.sh").is_file(), f"nada instala {programa}")
                        continue
                    repo = next((programa.replace(p, f"{RAIZ / d}/", 1) for p, d in EN_REPO.items()
                                 if programa.startswith(p)), None)
                    if repo:
                        self.assertTrue(os.path.isfile(repo), f"no existe {programa}. {rompe(fichero)}")
                        self.assertTrue(os.access(repo, os.X_OK),
                                        f"{programa} sin permiso de ejecución. {rompe(fichero)}")
                    else:
                        self.assertIsNotNone(shutil.which(os.path.expanduser(programa)),
                                             f"falta `{programa}`: «{orden}» no hará nada. {rompe(fichero)}")

    def test_cada_script_que_se_nombra_existe(self):
        fuentes = [*RAIZ.glob("hypr/**/*.lua"), *RAIZ.glob("hypr/**/*.sh"), *RAIZ.glob("hypr/*.conf"),
                   *RAIZ.glob("inicializador/*.sh"),
                   *(f for p in ("ts", "tsx") for f in RAIZ.glob(f"ags/**/*.{p}") if "@girs" not in f.parts)]
        halladas = 0
        for fuente in fuentes:
            texto = "\n".join(l for l in fuente.read_text().splitlines()
                              if not l.lstrip().startswith(("#", "--", "//", "*", "/*")))
            rutas = re.findall(r"\.config/(hypr|inicializador|ags)/((?:scripts/)?[\w./-]+\.(?:sh|py))", texto)
            rutas += [("hypr", "scripts/" + ruta) for ruta in re.findall(
                r'(?:script_hypr|rutaScriptHypr)\("([\w./-]+\.(?:sh|py))"\)', texto)]
            rutas += [("hypr", "scripts/" + ruta) for ruta in re.findall(
                r"GIGISHELL_HYPR_DIR[^\n]*?}/scripts/([\w./-]+\.(?:sh|py))", texto)]
            for carpeta, ruta in rutas:
                halladas += 1
                with self.subTest(f"{carpeta}/{ruta}"):
                    self.assertTrue((RAIZ / carpeta / ruta).is_file(),
                                    f"no existe {carpeta}/{ruta}. {rompe(str(fuente.relative_to(RAIZ)))}")
        self.assertGreater(halladas, 30, "la búsqueda dejó de ver las rutas")


if __name__ == "__main__":
    unittest.main()
