"""El config de Hyprland, y todo lo que el shell le manda, sigue siendo aceptado por ESTE Hyprland.

`Hyprland --verify-config` ejecuta el Lua sin arrancar compositor y rechaza claves, campos, eventos,
animaciones y argumentos de dispatcher desconocidos. Va con HOME y XDG_RUNTIME_DIR temporales y sin
las variables de sesión, así que no toca la sesión viva."""

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from comun import (RAIZ, correr, exigir, exigir_sesion, leer, rompe, salida, sin_comentarios_lua,
                   sin_comentarios_ts)

PERFILES_GPU = ("laptop-hibrida", "sobremesa-nvidia", "sobremesa-amd", "integrada")

# Lo que AGS escribe desde Ajustes y lee el config: datos inventados que recorren TODOS los campos.
PANTALLA = {"monitors": {
    "Acme Visor 1": {"mode": "2560x1440@143.97Hz", "position": "0x0", "scale": 1.25, "transform": 0,
                     "bitdepth": 10, "cm": "srgb", "sdrBrightness": 1.1, "sdrSaturation": 1.05,
                     "mirrorOf": "none"},
    "Acme Visor 2": {"enabled": False},
    "Acme Visor 3": {"mirrorOf": "DP-1", "position": "auto"},
}}
DISPOSITIVOS = {
    "tamanoCursor": 24, "temaCursor": "Tema-Inventado", "kbLayout": "es,us", "kbVariant": "",
    "repeatRate": 30, "repeatDelay": 500, "numlock": True, "followMouse": 1, "sensitivity": 0.2,
    "accelProfile": "flat", "forceNoAccel": False, "leftHanded": False, "mouseNaturalScroll": False,
    "mouseScrollFactor": 1.5, "touchpadNaturalScroll": True, "touchpadScrollFactor": 0.4,
    "tapToClick": True, "tapButtonMap": "lmr", "disableWhileTyping": True, "clickfinger": True,
    "middleEmulation": True, "dragLock": True, "warpCambioMonitor": 2,
}


def verificar(config, hogar, runtime):
    """(correcto, informe) de `Hyprland --verify-config`."""
    r = subprocess.run(
        ["Hyprland", "--verify-config", "-c", str(config)],
        env={"PATH": "/usr/bin:/bin", "HOME": str(hogar), "XDG_RUNTIME_DIR": str(runtime), "LC_ALL": "C.UTF-8"},
        capture_output=True, text=True, errors="replace", timeout=60, stdin=subprocess.DEVNULL)
    texto = r.stdout + r.stderr
    informe = texto.split("Config parsing result:", 1)[-1].strip()
    return r.returncode == 0 and informe == "config ok", informe[:2000]


class Base(unittest.TestCase):
    def setUp(self):
        exigir("Hyprland")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.hogar = self.dir / "hogar"
        self.gigi = self.hogar / ".config" / "gigishell"
        self.gigi.mkdir(parents=True)
        self.runtime = self.dir / "run"
        self.runtime.mkdir(mode=0o700)

    def comprobar(self, config, *ficheros):
        correcto, informe = verificar(config, self.hogar, self.runtime)
        self.assertTrue(correcto, f"Este Hyprland rechaza el config:\n{informe}\n{rompe(*ficheros)}")

    def trozo(self, lineas):
        ruta = self.dir / "trozo.lua"
        ruta.write_text("\n".join(lineas) + "\n")
        return ruta


class ConfigDelRepo(Base):
    def test_el_verificador_detecta_de_verdad(self):
        # Si una versión dejara de validar, el resto saldría en verde sin comprobar nada.
        for malo in ('hl.config({ general = { opcion_inexistente = 1 } })',
                     'hl.window_rule({ match = { class = "x" }, campo_inexistente = true })',
                     'hl.on("evento.inexistente", function() end)',
                     'local _ = hl.dsp.focus({ campo_inexistente = 1 })'):
            correcto, informe = verificar(self.trozo([malo]), self.hogar, self.runtime)
            self.assertFalse(correcto, f"--verify-config ya no rechaza `{malo}` ({informe}): "
                                       "estos contratos han dejado de comprobar nada")

    def test_cada_perfil_de_gpu_con_ajustes_de_pantalla_y_dispositivos(self):
        (self.gigi / "display.json").write_text(json.dumps(PANTALLA))
        (self.gigi / "devices.json").write_text(json.dumps(DISPOSITIVOS))
        for perfil in PERFILES_GPU:
            with self.subTest(perfil=perfil):
                (self.gigi / "gpu-perfil").write_text(perfil + "\n")
                self.comprobar(RAIZ / "hypr/hyprland.lua", "hypr/hyprland.lua", "hypr/gigishell/*.lua",
                               f"hypr/gigishell/gpu/{perfil}.lua")

    def test_los_ajustes_reales_de_esta_maquina(self):
        real = Path(os.environ.get("HOME", "/nonexistent"), ".config/gigishell")
        nombres = [n for n in ("display.json", "devices.json", "preferences.json", "gpu-perfil")
                   if (real / n).is_file()]
        if not nombres:
            self.skipTest("sin ajustes propios en ~/.config/gigishell")
        for nombre in nombres:
            shutil.copy(real / nombre, self.gigi / nombre)
        self.comprobar(RAIZ / "hypr/hyprland.lua", "hypr/gigishell/pantalla.lua",
                       "hypr/gigishell/dispositivos.lua", "~/.config/gigishell/" + ", ".join(nombres))


class LoQueSoloSeEjecutaDespues(Base):
    """Funciones de binds, temporizadores y órdenes de AGS/scripts: `--verify-config` no las ejecuta."""

    def fuentes(self, *patrones):
        for patron in patrones:
            yield from sorted(RAIZ.glob(patron))

    def test_cada_funcion_hl_que_se_llama_existe(self):
        usadas = {}
        for f in self.fuentes("hypr/**/*.lua", "ags/**/*.ts", "ags/**/*.tsx", "hypr/scripts/**/*.py",
                              "hypr/scripts/**/*.sh", "hypr/hypridle.conf"):
            texto = f.read_text()
            texto = sin_comentarios_lua(texto) if f.suffix == ".lua" else sin_comentarios_ts(texto)
            if f.suffix in (".py", ".sh", ".conf"):
                texto = re.sub(r"^\s*#.*$", "", texto, flags=re.M)
            for nombre in re.findall(r"\bhl(?:\.[a-z_]+)+(?=\s*[({])", texto):
                usadas.setdefault(nombre, set()).add(str(f.relative_to(RAIZ)))
        self.assertGreater(len(usadas), 30, "la extracción de llamadas hl.* dejó de encontrar nada")
        lineas = []
        for nombre, donde in sorted(usadas.items()):
            aviso = f"ya no existe {nombre}. {rompe(*sorted(donde)[:4])}".replace('"', "'")
            partes = nombre.split(".")
            camino = " and ".join(".".join(partes[:i]) for i in range(2, len(partes) + 1))
            lineas.append(f'assert({camino}, "{aviso}")')
        self.comprobar(self.trozo(lineas), "ver el aviso de arriba")

    def test_los_dispatchers_que_mandan_ags_y_los_scripts(self):
        expresiones = {}
        for f in self.fuentes("ags/**/*.ts", "ags/**/*.tsx", "hypr/scripts/**/*.py", "hypr/scripts/**/*.sh",
                              "hypr/hypridle.conf", "inicializador/*.sh", "hypr/gigishell/*.lua"):
            texto = f.read_text()
            if f.suffix == ".lua":
                texto = sin_comentarios_lua(texto)
            elif f.suffix in (".ts", ".tsx"):
                texto = sin_comentarios_ts(texto)
            else:
                if f.suffix == ".py":
                    texto = re.sub(r'"""[\s\S]*?"""', "", texto)
                    texto = re.sub(r'"\s*\n\s*f?"', "", texto)  # literales partidos en varias líneas
                texto = re.sub(r"^\s*#.*$", "", texto, flags=re.M)
            for expresion in extraer_dispatchers(texto, f.suffix):
                expresiones.setdefault(expresion, set()).add(str(f.relative_to(RAIZ)))
        self.assertGreater(len(expresiones), 15, "la extracción de dispatchers dejó de encontrar nada")
        lineas, origen = [], []
        for expresion, donde in sorted(expresiones.items()):
            lineas.append(f"do local _ = {expresion} end")
            origen.append(f"línea {len(lineas)}: {expresion}  <- {', '.join(sorted(donde)[:3])}")
        # Uno por uno solo si falla el lote: el informe de Hyprland no siempre dice la línea.
        correcto, informe = verificar(self.trozo(lineas), self.hogar, self.runtime)
        if correcto:
            return
        malos = []
        for linea, donde in zip(lineas, origen):
            bien, detalle = verificar(self.trozo([linea]), self.hogar, self.runtime)
            if not bien:
                malos.append(f"{donde}\n    {detalle.splitlines()[0]}")
        self.fail("Dispatchers que este Hyprland ya no acepta:\n" + "\n".join(malos or [informe]))

    def test_las_ordenes_de_configuracion_en_vivo_de_ags(self):
        # Ajustes > Dispositivos arma `hl.config({input=…})` a partir de esta tabla.
        fichero = "ags/servicios/dispositivos/hyprland.ts"
        tabla = re.search(r"const LIVE_LUA_PATHS[^=]*= \{(.*?)^\}", leer(fichero), re.M | re.S)
        self.assertIsNotNone(tabla, "el test ya no encuentra LIVE_LUA_PATHS: actualízalo")
        lineas = []
        for clave, ruta in re.findall(r"(\w+): \[([^\]]+)\]", tabla[1]):
            self.assertIn(clave, DISPOSITIVOS, f"ajuste nuevo sin valor de muestra en este test: {clave}")
            valor = json.dumps(DISPOSITIVOS[clave])
            for nombre in reversed(re.findall(r'"(\w+)"', ruta)):
                valor = f"{{ {nombre} = {valor} }}"
            lineas.append(f"hl.config({{ input = {valor} }})")
        self.assertGreater(len(lineas), 15, "la extracción de LIVE_LUA_PATHS dejó de encontrar nada")
        self.comprobar(self.trozo(lineas), fichero)

        literales = set()
        for f in self.fuentes("ags/**/*.ts", "ags/**/*.tsx"):
            for orden in re.findall(r"""["'`](?:eval )?(hl\.(?:config|env)\(.*?\))["'`]""",
                                    sin_comentarios_ts(f.read_text())):
                if "${tabla(config)}" in orden:  # la tabla de opciones ya está cubierta arriba
                    continue
                orden = re.sub(r'\$\{[^{}]*"true"[^{}]*\}', "true", orden)
                literales.add((re.sub(r"\$\{[^{}]*\}", "1", orden), str(f.relative_to(RAIZ))))
        self.assertGreater(len(literales), 3, "la extracción de órdenes hl.config/env dejó de encontrar nada")
        for orden, donde in sorted(literales):
            with self.subTest(orden=orden):
                self.comprobar(self.trozo([orden]), donde)


def extraer_dispatchers(texto, sufijo):
    """Cada `hl.dsp.x.y(…)` del texto, con las interpolaciones rellenas con un valor de muestra.

    Del Lua solo salen los de argumentos literales: con variables no se pueden evaluar sueltos (su
    nombre lo comprueba el test de arriba)."""
    for inicio in re.finditer(r"\bhl\.dsp(?:\.[a-z_]+)+\(", texto):
        fondo, i = 1, inicio.end()
        while i < len(texto) and fondo:
            fondo += {"(": 1, ")": -1}.get(texto[i], 0)
            i += 1
        if fondo:
            continue
        expresion = texto[inicio.start():i]
        if sufijo == ".py":  # f-string: `{{` y `}}` son llaves literales; el resto, interpolación
            expresion = re.sub(r"\{\{|\}\}|\{([^{}]+)\}",
                               lambda m: muestra(m[1], m.string[:m.start()]) if m[1] else m[0][0], expresion)
        elif sufijo != ".lua":
            expresion = re.sub(r"\$\{([^{}]+)\}|\$([a-zA-Z_]+)",
                               lambda m: muestra(m.group(1) or m.group(2), m.string[:m.start()]), expresion)
        expresion = " ".join(expresion.split())
        # Trozos de cadena concatenados o nombres sueltos: no es una expresión evaluable.
        sin_cadenas = re.sub(r"'[^']*'|\"[^\"]*\"", "''", expresion[len(inicio.group(0)):-1])
        sueltos = re.sub(r"\b[a-z_A-Z]+\s*=(?!=)", "", sin_cadenas)
        if re.search(r"\b(?!true\b|false\b|nil\b)[a-z_A-Z]+\b|\.\.", sueltos):
            continue
        yield expresion


def muestra(nombre, antes):
    """Valor de muestra para una interpolación, según su nombre y lo que la precede."""
    bajo = nombre.lower()
    if re.search(r"direction\s*=\s*'$", antes):
        return "left"
    if "literal" in bajo:
        return "'x'"
    if "true" in bajo:
        return "false"
    if "modo" in bajo:
        return "fullscreen"
    if "accion" in bajo or "action" in bajo:
        return "toggle"
    return "1"


class SesionViva(unittest.TestCase):
    def test_el_config_cargado_no_tiene_errores(self):
        exigir_sesion()
        errores = salida("hyprctl", "configerrors", rompera=("hypr/gigishell/*.lua",)).strip()
        self.assertEqual(errores, "", "Hyprland informa errores en el config vivo. " + rompe("hypr/gigishell/*.lua"))


class SintaxisLua(unittest.TestCase):
    def test_todos_los_lua_compilan_con_el_lua_instalado(self):
        exigir("luac")
        for f in sorted((RAIZ / "hypr").glob("**/*.lua")):
            r = correr("luac", "-p", str(f))
            self.assertEqual(r.returncode, 0, f"{r.stderr.strip()}\n{rompe(str(f.relative_to(RAIZ)))}")


if __name__ == "__main__":
    unittest.main()
