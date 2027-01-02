"""Orion y su sección Temas manejados de verdad: el shell real en un Hyprland sin pantalla
(`_jaula_hyprland.py`), pulsando sus botones y comprobando lo que escriben y lo que se ve.

En cada prueba se exige, además, que el shell no registre ningún error y que al cerrar Orion no
quede en marcha ningún proceso que no estuviera antes."""

import collections
import json
import os
import re
import subprocess
import time
import unittest
from pathlib import Path

from _accesibilidad import CAMPO, Widgets
from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar
from comun import RAIZ

ERRORES = re.compile(r"JS ERROR|TypeError|ReferenceError|RangeError|SyntaxError|CRITICAL \*\*|-CRITICAL \*\*")
TARJETA = (200, 96)
FRANJAS = [{"id": "dia", "nombre": "Día", "start": "09:00"},
           {"id": "tarde", "nombre": "Tarde", "start": "18:30"},
           {"id": "noche", "nombre": "Noche", "start": "21:30"}]
ATAJO = "SUPER+ALT+SPACE"
e = w = None


def setUpModule():
    global e, w
    e = Escritorio()
    e.arrancar_fondos()
    e.arrancar_shell()
    w = Widgets("Temas", e)


def tearDownModule():
    if e:
        e.cerrar()


def procesos():
    """Lo que corre dentro de la jaula. Los servicios que D-Bus arranca bajo demanda no cuentan."""
    cuenta = collections.Counter()
    for d in Path("/proc").iterdir():
        if not d.name.isdigit() or int(d.name) == os.getpid():
            continue
        try:
            args = (d / "cmdline").read_bytes().split(b"\0")
        except OSError:
            continue
        orden = b" ".join(args[:3]).decode(errors="replace").strip()
        if orden and not orden.startswith("/usr/lib/"):
            cuenta[orden] += 1
    return cuenta


def abierto():
    return "orion" in e.capas()


class Caso(unittest.TestCase):
    def setUp(self):
        e.vaciar()
        self.assertFalse(abierto(), "Orion ya estaba abierto")
        self.antes = procesos()
        self.marca = len(e.registro("ags"))
        self.addCleanup(self.cerrar_limpio)  # corre aunque falle el `setUp` de una clase hija

    def cerrar_limpio(self):
        if abierto():
            e.pulsar(ATAJO)
        self.assertTrue(esperar(lambda: not abierto()), "Orion no se cierra")
        e.vaciar()
        sobran = lambda: procesos() - self.antes
        self.assertTrue(esperar(lambda: not sobran(), 15), f"al cerrar Orion siguen en marcha: {dict(sobran())}")
        errores = [x for x in e.registro("ags")[self.marca:].splitlines() if ERRORES.search(x)]
        self.assertEqual(errores, [], "el shell ha registrado errores")

    def abrir(self, seccion=None):
        e.pulsar(ATAJO)
        self.assertTrue(esperar(abierto), "Orion no se abre")
        time.sleep(0.8)
        if seccion:
            w.pulsar(seccion)
            time.sleep(0.8)


class Apertura(Caso):
    def test_abrir_y_cerrar_varias_veces(self):
        for _ in range(5):
            self.abrir()
            e.pulsar(ATAJO)
            self.assertTrue(esperar(lambda: not abierto()), "no se cierra con su atajo")

    def test_se_cierra_con_escape(self):
        self.abrir()
        e.pulsar("Escape")
        self.assertTrue(esperar(lambda: not abierto()), "Escape no lo cierra")

    def test_cada_seccion_se_abre(self):
        self.abrir()
        for seccion, se_lee in (("Aplicaciones", "Aplicaciones"), ("Temas", "Fondos de pantalla"),
                                ("Atajos", "Atajos"), ("Inicio", "TEMA ACTUAL")):
            w.pulsar(seccion)
            self.assertTrue(w.hay(se_lee), f"{seccion}: no se lee «{se_lee}»: {w.textos()}")
            time.sleep(1.5)

    def test_buscar_y_abrir_una_aplicacion(self):
        self.abrir()
        for letra in "kitty":
            e.entrada.pulsar([], letra)
        time.sleep(1.5)
        e.pulsar("Return")
        self.assertTrue(esperar(lambda: any(v["class"] == "kitty" for v in e.ventanas()), 20),
                        f"Intro no abre kitty; se lee {w.textos()}")
        self.assertTrue(esperar(lambda: not abierto()), "Orion sigue abierto tras lanzar")


class Temas(Caso):
    """Cada prueba parte de las tres franjas de fábrica, sin grupos ni ajustes por fondo."""

    def setUp(self):
        self.config = e.casa / ".config/gigishell/wallpapers.json"
        base = json.loads(self.config.read_text()) if self.config.exists() else {}
        base.update(franjas=FRANJAS, grupos=[], fondos={})
        self.config.parent.mkdir(parents=True, exist_ok=True)
        self.config.write_text(json.dumps(base))
        time.sleep(1)
        super().setUp()
        self.abrir("Temas")
        w.pulsar("Inicio")  # se vuelve a entrar para que pinte la config recién escrita
        w.pulsar("Temas")
        # Temas recuerda la subvista y el modo edición entre aperturas: se dejan como al principio.
        for _ in range(3):  # el selector está dentro del grupo: dos niveles
            if w.hay("Fondos de pantalla", 1):
                break
            w.pulsar("", medida=(28, 28))
        if w.hay("Modo edición", 0):
            w.pulsar("Editar fondos y grupos")
        self.assertTrue(w.hay("Fondos de pantalla"), w.textos())

    def cfg(self):
        return json.loads(self.config.read_text())

    def puesto(self):
        ruta = e.casa / ".config/gigishell/wallpaper.json"
        return json.loads(ruta.read_text()) if ruta.exists() else {}

    def hasta(self, condicion, mensaje, limite=10):
        self.assertTrue(esperar(condicion, limite), mensaje() if callable(mensaje) else mensaje)

    def en_pantalla(self):
        """Lo que el demonio de fondos dice estar enseñando."""
        return subprocess.run(["awww", "query"], capture_output=True, text=True, timeout=10).stdout

    def se_ve(self, ruta):
        self.assertTrue(Path(ruta).is_file(), f"el fondo puesto no existe: {ruta}")
        if e.fondos:
            nombre = Path(ruta).stem
            self.hasta(lambda: nombre in self.en_pantalla(), lambda: f"awww no enseña {nombre}: {self.en_pantalla()}", 20)

    def cambia_el_fondo(self, pulsar):
        antes = self.puesto().get("current")
        pulsar()
        self.hasta(lambda: self.puesto().get("current") not in (None, antes), lambda: f"el fondo no cambia: {antes}", 20)
        self.se_ve(self.puesto()["current"])
        return self.puesto()["current"]

    def poner_la_segunda(self):
        """Para que la primera tarjeta no sea ya la puesta (el sorteo del arranque puede elegirla)."""
        w.pulsar("", medida=TARJETA, cual=1)
        time.sleep(3)

    # ── Rejilla ──────────────────────────────────────────────────────────────
    def test_fondo_aleatorio(self):
        self.cambia_el_fondo(lambda: w.pulsar("Fondo aleatorio"))

    def test_elegir_un_fondo(self):
        self.poner_la_segunda()
        tarjeta = lambda n: self.cambia_el_fondo(lambda: w.pulsar("", medida=TARJETA, cual=n))
        primero, segundo = tarjeta(0), tarjeta(1)
        self.assertNotEqual(primero, segundo)
        self.assertEqual(tarjeta(0), primero, "la misma tarjeta pone otro fondo")

    def test_interruptor_de_fondo_aleatorio_al_iniciar(self):
        antes = self.puesto().get("randomOnStart", True)
        for esperado in (not antes, antes):
            w.pulsar("", medida=(28, 16))
            self.hasta(lambda: self.puesto().get("randomOnStart") == esperado, lambda: f"sigue {self.puesto()}")

    # ── Franjas horarias ─────────────────────────────────────────────────────
    def franjas(self):
        return {f["nombre"]: f["start"] for f in self.cfg()["franjas"]}

    def test_anadir_renombrar_cambiar_hora_y_quitar_una_franja(self):
        w.pulsar("Franjas horarias")
        w.pulsar("Añadir franja")
        self.hasta(lambda: self.franjas().get("Nueva franja") == "12:00", lambda: str(self.franjas()))
        w.escribir("Nueva franja", "Siesta")
        self.hasta(lambda: self.franjas().get("Siesta") == "12:00", lambda: str(self.franjas()))
        w.escribir("12:00", "1330")
        self.hasta(lambda: self.franjas().get("Siesta") == "13:30", lambda: str(self.franjas()))
        w.escribir("13:30", "xx")
        self.assertEqual(self.franjas()["Siesta"], "13:30", "una hora que no lo es se ha guardado")
        w.escribir("13:30", "0900")
        self.assertEqual(self.franjas()["Siesta"], "13:30", "acepta la hora de otra franja")
        quitar = w.buscar("")[1:]  # el primero es el de volver
        self.assertEqual(len(quitar), 4, "no hay un botón de quitar por franja")
        orden = sorted(self.franjas(), key=self.franjas().get)
        w.pulsar("", cual=1 + orden.index("Siesta"))
        self.hasta(lambda: sorted(self.franjas()) == ["Día", "Noche", "Tarde"], lambda: str(self.franjas()))

    def test_crear_las_franjas_cuando_no_hay(self):
        w.pulsar("Franjas horarias")
        for _ in FRANJAS:
            w.pulsar("", cual=1)
        self.hasta(lambda: self.cfg()["franjas"] == [], lambda: str(self.franjas()))
        w.pulsar("Crear día, tarde y noche")
        self.hasta(lambda: len(self.cfg()["franjas"]) == 3, lambda: str(self.franjas()))

    # ── Ficha de un fondo ────────────────────────────────────────────────────
    def ficha(self):
        w.pulsar("Editar fondos y grupos")
        w.pulsar("", medida=TARJETA, cual=0)
        self.assertTrue(w.hay("Crear grupo con este fondo"), w.textos())

    def ajuste_del_fondo(self):
        fondos = self.cfg()["fondos"]
        self.assertLessEqual(len(fondos), 1, fondos)
        return next(iter(fondos.values()), {})

    def test_ficha_aplicar_y_marcar_franjas(self):
        self.poner_la_segunda()
        self.ficha()
        self.cambia_el_fondo(lambda: w.pulsar("Aplicar ahora"))
        w.pulsar("Noche")
        self.hasta(lambda: self.ajuste_del_fondo().get("franjas") == ["dia", "tarde"], lambda: str(self.cfg()["fondos"]))
        w.pulsar("Noche")
        self.hasta(lambda: "franjas" not in self.ajuste_del_fondo(), lambda: str(self.cfg()["fondos"]))

    def test_ficha_quitar_enfatizacion(self):
        self.ficha()
        w.pulsar("", medida=(28, 16))
        self.hasta(lambda: self.ajuste_del_fondo().get("sinEnfasis") is True, lambda: str(self.cfg()["fondos"]))
        w.pulsar("", medida=(28, 16))
        self.hasta(lambda: not self.ajuste_del_fondo().get("sinEnfasis"), lambda: str(self.cfg()["fondos"]))

    def test_ficha_ajustes_de_imagen_y_restablecer(self):
        self.ficha()
        barras = w.buscar(rol="slider")
        self.assertGreaterEqual(len(barras), 6, "faltan deslizadores")
        w.enfocar(barras[0])
        for _ in range(5):
            e.pulsar("Right")
        self.hasta(lambda: any(json_valores(self.cfg()["fondos"])), lambda: f"no se guarda: {self.cfg()['fondos']}")
        w.pulsar("Restablecer")
        self.hasta(lambda: not any(json_valores(self.cfg()["fondos"])), lambda: f"sigue: {self.cfg()['fondos']}")

    # ── Grupos ───────────────────────────────────────────────────────────────
    def grupo(self):
        grupos = self.cfg()["grupos"]
        self.assertEqual(len(grupos), 1, grupos)
        return grupos[0]

    def crear_grupo(self):
        self.ficha()
        w.pulsar("Crear grupo con este fondo")
        self.hasta(lambda: len(self.cfg()["grupos"]) == 1, "no se crea el grupo")

    def test_grupo_nombre_tramos_y_horas(self):
        self.crear_grupo()
        nombre = self.grupo()["nombre"]
        w.escribir(nombre, "Paisajes")
        self.hasta(lambda: self.grupo()["nombre"] == "Paisajes", lambda: str(self.grupo()))
        w.pulsar("Día y noche")
        self.hasta(lambda: len(self.grupo()["tramos"]) == 2, lambda: str(self.grupo()))
        w.pulsar("+ Añadir tramo")
        self.hasta(lambda: len(self.grupo()["tramos"]) == 3, lambda: str(self.grupo()))
        horas = lambda: [t["start"] for t in self.grupo()["tramos"]]
        vieja = horas()[-1]
        w.escribir(vieja, "0415")
        self.hasta(lambda: "04:15" in horas() and vieja not in horas(), lambda: str(horas()))
        self.assertEqual(horas(), sorted(horas()), "los tramos no quedan en orden")
        w.escribir("04:15", "0520")  # la segunda edición del mismo tramo
        self.hasta(lambda: "05:20" in horas(), lambda: f"la segunda edición no se aplica: {horas()}")

    def test_grupo_anadir_y_quitar_una_imagen(self):
        self.crear_grupo()
        cuantas = lambda: len(json.dumps(self.grupo()["tramos"]).split("/Wallpapers/")) - 1
        self.assertEqual(cuantas(), 1)
        antes = len(w.buscar())
        w.pulsar("+ Añadir")
        self.hasta(lambda: len(w.buscar()) > antes, "no se abre el selector de imágenes")
        fondos = {f.stem for f in (RAIZ / "Wallpapers").rglob("*") if f.is_file()}
        candidatas = [t for t in w.textos() if t in fondos]  # el selector nombra cada una por su fichero
        self.assertTrue(candidatas, w.textos())
        w.pulsar(candidatas[-1])
        self.hasta(lambda: cuantas() == 2, lambda: str(self.grupo()))
        w.pulsar("×", cual=0)
        self.hasta(lambda: cuantas() == 1, lambda: str(self.grupo()))

    def test_grupo_aplicar_y_deshacer(self):
        self.crear_grupo()
        w.pulsar("Aplicar ahora")
        ident = self.grupo()["id"]
        self.hasta(lambda: self.puesto().get("currentGroup") == ident, lambda: str(self.puesto()), 20)
        self.se_ve(self.puesto()["current"])
        w.pulsar("Deshacer grupo")
        self.hasta(lambda: self.cfg()["grupos"] == [], lambda: str(self.cfg()["grupos"]))


    def horas(self):
        return [t["start"] for t in self.grupo()["tramos"]]

    def test_grupo_plantillas_y_quitar_un_tramo(self):
        self.crear_grupo()
        w.pulsar("Día, tarde y noche")
        self.hasta(lambda: len(self.grupo()["tramos"]) == 3, lambda: str(self.grupo()))
        antes = self.horas()
        w.pulsar("", medida=(26, 26), cual=1)
        self.hasta(lambda: self.horas() == [antes[0], antes[2]], lambda: str(self.horas()))

    def test_grupo_como_mis_franjas(self):
        self.crear_grupo()
        w.pulsar("Como mis franjas")
        esperadas = [f["start"] for f in FRANJAS]
        self.hasta(lambda: self.horas() == esperadas, lambda: str(self.horas()))

    def test_ficha_de_una_imagen_del_grupo(self):
        self.crear_grupo()
        w.pulsar("", medida=(170, 52))
        self.assertTrue(w.hay("Énfasis"), w.textos())
        self.assertNotIn("Aplicar ahora", w.textos(), "dentro de un grupo no se aplica una imagen suelta")
        w.pulsar("", medida=(28, 16))
        self.hasta(lambda: self.ajuste_del_fondo().get("sinEnfasis") is True, lambda: str(self.cfg()["fondos"]))
        w.pulsar("", medida=(28, 28))
        self.assertTrue(w.hay("+ Añadir tramo"), f"no vuelve al grupo: {w.textos()}")

    def test_ficha_sin_franjas_lleva_a_configurarlas(self):
        config = self.cfg()
        config["franjas"] = []
        self.config.write_text(json.dumps(config))
        time.sleep(1)
        self.ficha()
        w.pulsar("Configurar franjas")
        self.assertTrue(w.hay("Crear día, tarde y noche"), w.textos())

    def test_ficha_volver_a_los_colores_calculados(self):
        self.ficha()
        # Se apaga el énfasis solo para que el fondo quede escrito con su ruta.
        w.pulsar("", medida=(28, 16))
        self.hasta(lambda: self.cfg()["fondos"], "no se escribe el fondo")
        config = self.cfg()
        ruta = next(iter(config["fondos"]))
        config["fondos"][ruta] = {"acentos": ["#ff0000", None, None]}
        self.config.write_text(json.dumps(config))
        time.sleep(1)
        w.pulsar("", medida=(28, 28))
        w.pulsar("", medida=TARJETA, cual=0)
        w.pulsar("Volver a los calculados")
        self.hasta(lambda: "acentos" not in self.ajuste_del_fondo(), lambda: str(self.cfg()["fondos"]))


def json_valores(o):
    """Todos los números que haya, a cualquier profundidad."""
    if isinstance(o, dict):
        o = list(o.values())
    if isinstance(o, list):
        return [n for x in o for n in json_valores(x)]
    return [o] if isinstance(o, (int, float)) and not isinstance(o, bool) else []


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags", "awww"),
                      requiere_atspi=True)
    unittest.main(verbosity=2)
