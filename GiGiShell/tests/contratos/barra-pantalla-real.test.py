#!/usr/bin/env python3
"""La barra y la pantalla, con el shell de verdad en un Hyprland sin pantalla (`_jaula_hyprland.py`):
los gestos con Ctrl de las pastillas de escritorio, conectar y desconectar monitores, y lo que se ve
con varias resoluciones y escalas. No compara con capturas de referencia: comprueba invariantes.

Uso: `python3 tests/contratos/barra-pantalla-real.test.py [Clase.test_...]`."""

import importlib.util
import json
import subprocess
import time
import unittest
from pathlib import Path

from _accesibilidad import Widgets
from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar

_espec = importlib.util.spec_from_file_location("ajustes_real", Path(__file__).with_name("ajustes-real.test.py"))
ajustes = importlib.util.module_from_spec(_espec)
_espec.loader.exec_module(ajustes)

ALTO = 39  # `BAR_HEIGHT`
MARCA = "\U000f0425"  # el botón de energía: solo lo tiene la barra
ARCH = "\U000f08c7"
BARRA = "gtk4-layer-shell"
# Lo que AstalHyprland suelta por su cuenta cuando cambian los monitores o no queda ventana activa.
RUIDO = ajustes.RUIDO_DE_ARRANQUE

e = w = shell = None


def setUpModule():
    global e, w, shell
    e = Escritorio()
    cfg = e.casa / ".config/gigishell"
    cfg.mkdir(parents=True, exist_ok=True)
    try:
        preferencias = json.loads((cfg / "preferences.json").read_text())
    except (OSError, ValueError):
        preferencias = {}
    # La barra fija, y sin la mascota: se mueve bajo la barra y ensuciaría las capturas.
    (cfg / "preferences.json").write_text(json.dumps({**preferencias, "barAutoHide": False, "lagartoBarra": False}))
    e.arrancar_fondos()
    shell = e.arrancar_shell()
    time.sleep(5)  # los `init*` de fondo y el OSD del arranque
    w = Widgets(MARCA, e)


def tearDownModule():
    if e:
        e.cerrar()


def hypr(*orden):
    r = subprocess.run(["hyprctl", *orden], capture_output=True, text=True, timeout=10)
    if r.stdout.strip() != "ok":
        raise AssertionError(f"hyprctl {' '.join(orden)}: {r.stdout.strip()}")


def peticion(nombre):
    subprocess.run(["ags", "request", nombre], capture_output=True, timeout=10, check=True)
    time.sleep(1.2)


def monitores():
    return {m["name"]: m for m in e.hypr("monitors") or []}


def superficies(monitor):
    niveles = (e.hypr("layers") or {}).get(monitor, {}).get("levels", {})
    return [c for n in niveles.values() for c in n if c["namespace"] != "awww-daemon"]


def barras_de(monitor):
    return [c for c in superficies(monitor) if c["namespace"] == BARRA and c["h"] == ALTO]


def barras():
    """Las ventanas de barra según la accesibilidad, cada una como su lista (rol, texto, nodo)."""
    escritorio = w.Atspi.get_desktop(0)
    escritorio.clear_cache()
    ventanas = []
    for i in range(escritorio.get_child_count()):
        app = escritorio.get_child_at_index(i)
        for j in range(app.get_child_count() if app else 0):
            lista = list(w._andar(app.get_child_at_index(j)))
            if any(texto == MARCA for _, texto, _ in lista) and medida(lista[0][2]).height == ALTO:
                ventanas.append(lista)
    return ventanas


def medida(nodo):
    return nodo.get_extents(w.Atspi.CoordType.WINDOW)


def dentro_de(nodo, otro):
    for _ in range(40):
        nodo = nodo.get_parent()
        if nodo is None:
            return False
        if nodo == otro:
            return True
    return False


def numeros(barra):
    return [texto for rol, texto, _ in barra if rol == "button" and texto.isdigit()]


def numero_en_la_barra(n):
    """El centro del número `n` en la barra del primer monitor."""
    for barra in barras():
        for rol, texto, nodo in barra:
            if rol == "button" and texto == str(n):
                r = medida(nodo)
                return r.x + r.width // 2, r.y + r.height // 2
    raise AssertionError(f"no hay pastilla {n}: {[numeros(b) for b in barras()]}")


def memoria_del_shell():
    """MB residentes del proceso más grande de `ags run` (el shell) y sus hijos."""
    pendientes, mayor = [shell.pid], 0
    for pid in pendientes:
        try:
            for hijos in Path(f"/proc/{pid}/task").glob("*/children"):
                pendientes += [int(n) for n in hijos.read_text().split()]
            estado = Path(f"/proc/{pid}/status").read_text()
        except OSError:
            continue
        mayor = max(mayor, int(next((l.split()[1] for l in estado.splitlines() if l.startswith("VmRSS:")), 0)))
    return mayor / 1024


def clases_por_escritorio():
    return {v["class"]: v["workspace"]["id"] for v in e.ventanas()}


class Caso(unittest.TestCase):
    def setUp(self):
        self.marca = len(e.registro("ags"))
        self.antes = ajustes.procesos()

    def tearDown(self):
        errores = [x for x in e.registro("ags")[self.marca:].splitlines()
                   if ajustes.ERRORES.search(x) and not RUIDO.search(x)]
        self.assertEqual(errores, [], "el shell ha registrado errores")

    def hasta(self, condicion, mensaje, limite=8):
        self.assertTrue(esperar(condicion, limite), mensaje() if callable(mensaje) else mensaje)


class A_GestosConControl(Caso):
    """La barra no tiene el teclado: Wayland no le dice que Ctrl está apretado y hay que preguntarlo."""

    def setUp(self):
        e.vaciar()
        e.entrada.mover(960, 700)
        super().setUp()
        for n in (1, 2, 3):
            e.evaluar(f"hl.dispatch(hl.dsp.focus({{ workspace = {n} }}))")
            e.abrir_ventana(f"w{n}")
        e.entrada.mover(960, 700)
        self.hasta(lambda: any(numeros(b) == ["1", "2", "3"] for b in barras()),
                   lambda: f"pastillas: {[numeros(b) for b in barras()]}")

    def tecleado(self):
        """Lo que llega a una ventana de verdad al teclear: el teclado no se ha quedado en la barra."""
        destino = Path("/tmp/tecleado")
        destino.unlink(missing_ok=True)
        antes = len(e.ventanas())
        proceso = e._lanzar(["kitty", "--config", "NONE", "-o", "confirm_os_window_close=0", "--class", "teclado",
                             "sh", "-c", f"cat > {destino}"], "teclado")
        self.hasta(lambda: len(e.ventanas()) > antes and destino.exists(), "no abre la ventana de texto", 20)
        time.sleep(0.5)
        return proceso, lambda: destino.read_text() if destino.exists() else ""

    def comprobar_teclado(self, leer):
        e.pulsar("z")
        e.pulsar("Return")
        self.hasta(lambda: "z" in leer(), f"lo tecleado no llega a la ventana activa ({e.activa().get('class')})")

    def test_un_clic_normal_enfoca_y_devuelve_el_teclado(self):
        proceso, leer = self.tecleado()
        e.entrada.mover(*numero_en_la_barra(3))
        durante = []
        e.pulsar("mouse:272", mientras=lambda: (time.sleep(0.3), durante.append(e.activa().get("class"))))
        self.hasta(lambda: clases_por_escritorio()["teclado"] == 3 and e.escritorio() == 3, "sigue en el 3")
        # Mientras se aprieta, Hyprland no puede perder la ventana activa: cambiaría el borde y el resaltado.
        self.assertEqual(durante, ["teclado"])
        e.entrada.mover(960, 700)
        time.sleep(0.5)
        self.comprobar_teclado(leer)
        proceso.kill()

    def test_ctrl_clic_y_un_numero_renumera(self):
        e.entrada.mover(*numero_en_la_barra(2))
        e.pulsar("CTRL+mouse:272", mientras=lambda: time.sleep(0.1))
        time.sleep(0.4)
        self.assertEqual(e.escritorio(), 3, "Ctrl+clic no debe cambiar de escritorio")
        e.pulsar("5")
        self.hasta(lambda: clases_por_escritorio() == {"w1": 1, "w2": 5, "w3": 3},
                   lambda: f"no se renumera: {clases_por_escritorio()}")
        e.entrada.mover(960, 700)
        proceso, leer = self.tecleado()
        self.comprobar_teclado(leer)
        proceso.kill()

    def test_ctrl_clic_y_apartar_el_raton_abandona_y_devuelve_el_teclado(self):
        proceso, leer = self.tecleado()
        e.entrada.mover(*numero_en_la_barra(2))
        e.pulsar("CTRL+mouse:272", mientras=lambda: time.sleep(0.1))
        time.sleep(0.4)
        e.entrada.mover(960, 700)
        time.sleep(0.6)
        self.comprobar_teclado(leer)
        self.assertEqual(clases_por_escritorio()["w2"], 2)
        proceso.kill()

    def arrastrar(self, origen, destino, atajo):
        desde, hasta = numero_en_la_barra(origen), numero_en_la_barra(destino)
        e.entrada.mover(*desde)

        def recorrer():
            time.sleep(0.45)  # el arrastre empieza a los 300 ms
            # Se pasa de largo media pastilla: el destino se decide por el centro de la arrastrada.
            fin = hasta[0] + (24 if hasta[0] > desde[0] else -24)
            for paso in range(1, 9):
                e.entrada.mover(desde[0] + (fin - desde[0]) * paso // 8, desde[1])
            time.sleep(0.2)

        e.pulsar(atajo, mientras=recorrer)
        time.sleep(0.8)
        e.entrada.mover(960, 700)

    def test_arrastrar_desplaza_y_con_ctrl_intercambia(self):
        # Con tres se distinguen: desplazar el 1 al final arrastra a los demás; intercambiar no toca el 2.
        self.arrastrar(1, 3, "CTRL+mouse:272")
        self.hasta(lambda: clases_por_escritorio() == {"w1": 3, "w2": 2, "w3": 1},
                   lambda: f"Ctrl+arrastrar no intercambia: {clases_por_escritorio()}")
        self.arrastrar(1, 3, "mouse:272")
        self.hasta(lambda: clases_por_escritorio() == {"w3": 3, "w2": 1, "w1": 2},
                   lambda: f"arrastrar no desplaza: {clases_por_escritorio()}")


class A_MemoriaDeEscritorios(Caso):
    def test_cambiar_de_escritorio_no_acumula_memoria(self):
        def cambios_de_escritorio(n):
            for i in range(n):
                e.evaluar(f"hl.dispatch(hl.dsp.focus({{ workspace = {2 + i % 2} }}))")
                time.sleep(0.12)
            time.sleep(2)

        e.vaciar()
        cambios_de_escritorio(100)  # las primeras llenan cachés
        antes = memoria_del_shell()
        cambios_de_escritorio(400)
        crecido = memoria_del_shell() - antes
        # Cada cambio crea una pastilla y retira otra: retenidas eran unos 42 MB; liberadas, menos de 10.
        self.assertLess(crecido, 25, f"el shell ha crecido {crecido:.0f} MB en 400 cambios (partía de {antes:.0f})")


class B_Monitores(Caso):
    def setUp(self):
        e.vaciar()
        super().setUp()
        self.principal = next(n for n in monitores() if n != "SEGUNDA")
        self.addCleanup(self.quitar, "SEGUNDA")

    def conectar(self, nombre="SEGUNDA"):
        hypr("output", "create", "headless", nombre)
        self.hasta(lambda: barras_de(nombre), f"{nombre} se queda sin barra: {superficies(nombre)}", 15)

    def quitar(self, nombre):
        if nombre in monitores():
            hypr("output", "remove", nombre)
            self.hasta(lambda: nombre not in monitores(), f"no se quita {nombre}")
            time.sleep(2)

    def una_por_monitor(self):
        time.sleep(1)
        for nombre, m in monitores().items():
            self.assertEqual(len(barras_de(nombre)), 1, f"barras en {nombre}: {superficies(nombre)}")
            self.assertEqual(m["reserved"][1], ALTO, f"hueco reservado en {nombre}: {m['reserved']}")
        self.hasta(lambda: len(barras()) == len(monitores()), f"barras vivas: {len(barras())}")

    def test_un_monitor_nuevo_tiene_su_barra_y_sus_paneles(self):
        self.conectar()
        self.una_por_monitor()
        esperados = sorted([str(m["activeWorkspace"]["id"])] for m in monitores().values())
        self.hasta(lambda: sorted(numeros(b) for b in barras()) == esperados,
                   lambda: f"cada barra enseña sus escritorios: {[numeros(b) for b in barras()]} ≠ {esperados}")
        antes = len(superficies("SEGUNDA"))
        peticion("toggle-quicksettings")
        self.hasta(lambda: len(superficies("SEGUNDA")) > antes, f"sin panel: {superficies('SEGUNDA')}")
        peticion("toggle-quicksettings")

    def test_conectar_y_desconectar_varias_veces_no_apila_ni_deja_nada(self):
        antes = superficies(self.principal)
        for vuelta in range(5):
            self.conectar()
            self.una_por_monitor()
            self.quitar("SEGUNDA")
            self.una_por_monitor()
        self.assertEqual(len(superficies(self.principal)), len(antes), f"sobran: {superficies(self.principal)}")
        self.hasta(lambda: not (ajustes.procesos() - self.antes),
                   lambda: f"procesos de más: {dict(ajustes.procesos() - self.antes)}", 25)
        self.assertIsNone(shell.poll(), "el shell ha muerto")

    def test_conectar_y_desconectar_no_acumula_memoria(self):
        def vueltas(n):
            for _ in range(n):
                self.conectar()
                self.quitar("SEGUNDA")

        vueltas(5)  # las primeras llenan cachés que ya no vuelven a crecer
        antes = memoria_del_shell()
        vueltas(20)
        crecido = memoria_del_shell() - antes
        # Con las ventanas de cada conexión retenidas son unos 5 MB por vuelta; el vaivén del recolector
        # de basura, unos 10 MB en total.
        self.assertLess(crecido, 35, f"el shell ha crecido {crecido:.0f} MB en 20 conexiones (partía de {antes:.0f})")

    def test_se_quita_el_principal_estando_enfocado(self):
        self.conectar()
        e.evaluar(f'hl.dispatch(hl.dsp.focus({{ monitor = "{self.principal}" }}))')
        self.quitar(self.principal)
        try:
            self.una_por_monitor()
            subprocess.run(["notify-send", "Aviso de prueba", "tras quitar el monitor"], check=True, timeout=10)
            self.hasta(lambda: any(c["namespace"] == "notification-popups" for c in superficies("SEGUNDA")),
                       f"los avisos se quedan sin sitio: {superficies('SEGUNDA')}")
            antes = len(superficies("SEGUNDA"))
            peticion("toggle-power-menu")
            self.assertGreater(len(superficies("SEGUNDA")), antes, "sin menú de energía")
            peticion("toggle-power-menu")
        finally:
            hypr("output", "create", "headless", self.principal)
            self.hasta(lambda: barras_de(self.principal), "el principal vuelve sin barra", 15)


def captura(monitor):
    """(ancho, alto, filas RGB) del monitor, en píxeles lógicos."""
    ppm = subprocess.run(["grim", "-s", "1", "-o", monitor, "-t", "ppm", "-"],
                         capture_output=True, check=True, timeout=30).stdout
    _, dimensiones, _, datos = ppm.split(b"\n", 3)
    ancho, alto = map(int, dimensiones.split())
    return ancho, alto, [datos[y * ancho * 3:(y + 1) * ancho * 3] for y in range(alto)]


def cambios(antes, despues, desde_y):
    """La caja (x0, y0, x1, y1) de lo que ha cambiado de `desde_y` hacia abajo."""
    ancho, alto, a = antes
    b = despues[2]
    caja = None
    for y in range(desde_y, alto):
        if a[y] == b[y]:
            continue
        distintos = [x for x in range(ancho) if a[y][x * 3:x * 3 + 3] != b[y][x * 3:x * 3 + 3]]
        x0, x1 = distintos[0], distintos[-1]
        caja = (x0, y, x1, y) if caja is None else (min(caja[0], x0), caja[1], max(caja[2], x1), y)
    return caja


class C_Aspecto(Caso):
    # (modo, escala). 1366×768 es el portátil pequeño; 2560×1440 a 1.25 y 1920×1080 a 1.5, pantallas escaladas.
    PANTALLAS = (("1920x1080", 1), ("1920x1080", 1.25), ("1366x768", 1), ("2560x1440", 1.25),
                 ("1920x1080", 1.5), ("3840x2160", 1.5))

    @classmethod
    def setUpClass(cls):
        e.vaciar()
        cls.otros = list(monitores())
        hypr("output", "create", "headless", "PANTALLA")
        for nombre in cls.otros:
            hypr("eval", f'hl.monitor({{ output = "{nombre}", disabled = true }})')
        esperar(lambda: list(monitores()) == ["PANTALLA"], 10)

    def poner(self, modo, escala):
        hypr("eval", f'hl.monitor({{ output = "PANTALLA", mode = "{modo}@60", position = "0x0", scale = {escala} }})')
        ancho, alto = (round(int(v) / escala) for v in modo.split("x"))
        self.hasta(lambda: [(c["w"], c["h"]) for c in barras_de("PANTALLA")] == [(ancho, ALTO)],
                   lambda: f"{modo} a {escala}: la barra no ocupa {ancho}×{ALTO}: {superficies('PANTALLA')}", 12)
        time.sleep(1.5)
        return ancho, alto

    def test_los_iconos_caben_sin_pisarse_y_se_pintan(self):
        import gi
        gi.require_version("Pango", "1.0")
        gi.require_version("PangoCairo", "1.0")
        from gi.repository import Pango, PangoCairo
        contexto = PangoCairo.FontMap.get_default().create_context()

        def sin_dibujo(texto):
            linea = Pango.Layout.new(contexto)
            linea.set_font_description(Pango.FontDescription.from_string("JetBrainsMono Nerd Font 11"))
            linea.set_text(texto, -1)
            return linea.get_unknown_glyphs_count()

        for modo, escala in self.PANTALLAS:
            with self.subTest(modo=modo, escala=escala):
                ancho, _ = self.poner(modo, escala)
                (barra,) = barras()
                botones = [(texto, medida(n), n) for rol, texto, n in barra if rol in ("button", "toggle button")]
                hojas = [(texto, r) for texto, r, _ in botones]
                self.assertGreaterEqual(len(hojas), 5, f"apenas hay botones: {hojas}")
                for texto, r in hojas:
                    self.assertTrue(r.width > 0 and r.height > 0, f"«{texto}» no tiene tamaño")
                    self.assertTrue(r.x >= 0 and r.y >= 0 and r.x + r.width <= ancho and r.y + r.height <= ALTO,
                                    f"«{texto}» se sale de la barra: {r.x},{r.y} {r.width}×{r.height}")
                # Un botón dentro de otro (el volumen en la cápsula) no es un solape.
                pisados = [(a, b) for i, (a, r, x) in enumerate(botones) for b, s, y in botones[i + 1:]
                           if min(r.x + r.width, s.x + s.width) - max(r.x, s.x) > 0
                           and min(r.y + r.height, s.y + s.height) - max(r.y, s.y) > 0
                           and not dentro_de(x, y) and not dentro_de(y, x)]
                self.assertEqual(pisados, [], "botones solapados")
                tofu = [texto for _, texto, _ in barra if texto and sin_dibujo(texto)]
                self.assertEqual(tofu, [], "texto sin glifo en ninguna fuente")

                w_, h_, filas = captura("PANTALLA")
                self.assertEqual(w_, ancho)
                franja = [filas[y][x:x + 3] for y in range(ALTO) for x in range(0, ancho * 3, 3)]
                fondo = max(set(franja), key=franja.count)
                self.assertGreater(franja.count(fondo), len(franja) // 2, "la barra no tiene un fondo liso")
                self.assertLess(max(fondo), 40, f"el fondo de la barra no es el oscuro del estilo: {tuple(fondo)}")
                vacios = [texto for texto, r in hojas
                          if texto and all(filas[y][x * 3:x * 3 + 3] == fondo
                                           for y in range(r.y, r.y + r.height) for x in range(r.x, r.x + r.width))]
                self.assertEqual(vacios, [], "iconos con sitio pero sin pintar")

    def test_los_menus_cuelgan_de_la_barra_sin_salirse(self):
        for modo, escala in self.PANTALLAS:
            ancho, alto = self.poner(modo, escala)
            for menu in ("toggle-quicksettings", "toggle-notifications", "toggle-calendar"):
                with self.subTest(modo=modo, escala=escala, menu=menu):
                    antes = captura("PANTALLA")
                    peticion(menu)
                    despues = captura("PANTALLA")
                    # Un panel que no cabe agranda su superficie más allá de la pantalla.
                    fuera = [c for c in superficies("PANTALLA")
                             if c["w"] > ancho or c["h"] > alto or c["x"] < 0 or c["x"] + c["w"] > ancho]
                    peticion(menu)
                    self.assertEqual(fuera, [], f"superficies que no caben en {ancho}×{alto}")
                    caja = cambios(antes, despues, ALTO)
                    self.assertIsNotNone(caja, "no se ve nada bajo la barra")
                    x0, y0, x1, y1 = caja
                    print(f"  {modo}@{escala} {menu}: {x0},{y0} → {x1},{y1} de {ancho}×{alto}")
                    self.assertTrue(ALTO <= y0 <= ALTO + 12, f"no cuelga de la barra: {caja}")
                    self.assertTrue(x1 - x0 >= 100 and y1 - y0 >= 100, f"apenas se ve: {caja}")


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags", "awww",
                                 "grim", "notify-send"), requiere_atspi=True)
    unittest.main(verbosity=2)
