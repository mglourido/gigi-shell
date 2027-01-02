"""La ventana de Ajustes manejada de verdad: el shell real en un Hyprland sin pantalla
(`_jaula_hyprland.py`), con tus ajustes copiados, abriéndola, recorriendo sus secciones y pulsando
sus controles.

En cada prueba se exige que el shell no registre errores y que al cerrar Ajustes no quede en marcha
ningún proceso que no estuviera antes. La lista de secciones y la de ficheros que se estropean salen
del código: una sección o un JSON nuevos quedan cubiertos solos."""

import collections
import json
import os
import re
import shutil
import subprocess
import time
import unittest
from pathlib import Path

from _accesibilidad import CAMPO, Widgets
from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar, probar_grupos
from comun import RAIZ, leer, sin_comentarios_ts

ERRORES = re.compile(r"JS ERROR|TypeError|ReferenceError|RangeError|SyntaxError|CRITICAL \*\*|-CRITICAL \*\*")
# Con los JSON estropeados el shell sí debe quejarse en el registro: solo se buscan fallos de código.
ROTURAS = re.compile(r"JS ERROR|TypeError|ReferenceError|RangeError|no se pudo construir")
# Lo que AstalHyprland suelta al arrancar en la jaula, sin ninguna ventana. Solo se perdona ahí.
RUIDO_DE_ARRANQUE = re.compile(r"json_object_get_int_member|json_node_get_string|astal_hyprland_hyprland_get_client")
ATAJO = "SUPER+J"
ORION = "SUPER+ALT+SPACE"
INTERRUPTOR = (32, 20)
# Lo que las secciones lanzan y podría quedarse repitiéndose con el panel cerrado.
ESPIADAS = ("hyprctl", "bash", "sh", "pactl", "wpctl", "nmcli", "systemctl", "loginctl", "lpstat", "lpinfo",
            "lsblk", "df", "findmnt", "journalctl", "pkill", "pgrep", "timedatectl", "locale", "v4l2-ctl",
            "brightnessctl", "ddcutil", "getent", "python3", "xdg-mime", "cliphist", "bluetoothctl", "awww",
            "nvidia-smi", "jq", "magick", "lspci", "vulkaninfo", "glxinfo", "pacman", "checkupdates")
APUNTES = Path("/tmp/lanzados.log")
e = w = shell = casa = None


# ── La navegación, leída del código ──────────────────────────────────────────
def navegacion():
    """(hojas {id: (icono, rótulo, sección visible)}, grupos [(icono, rótulo, hijos)], orden de ids)."""
    codigo = sin_comentarios_ts(leer("ags/modulos/ajustes/panel/secciones.tsx"))
    textos = {var: json.loads(leer(f"ags/textos/ajustes/{f}.json"))
              for var, f in re.findall(r'import (\w+) from "(?:\.\./)+textos/ajustes/([\w-]+)\.json"', codigo)}

    def rotulo(var, ruta):
        valor = textos[var]
        for clave in ruta.strip(".").split("."):
            valor = valor[clave]
        return valor

    hojas = {i: (icono, rotulo(var, ruta))
             for i, var, ruta, icono in re.findall(
                 r'^\s+\w+: \{ id: "(\w+)", label: (\w+)((?:\.\w+)+), icon: "([^"]+)"', codigo, re.M)}
    grupos = [(icono, rotulo(var, ruta), re.findall(r'"(\w+)"', hijos))
              for var, ruta, icono, hijos in re.findall(
                  r'\{ id: "\w+", label: (\w+)((?:\.\w+)+), icon: "([^"]+)", hijos: \[([^\]]*)\] \}', codigo)]
    union = re.search(r"export type IdSeccion =(.*?)export type", codigo, re.S)
    declaradas = set(re.findall(r'"(\w+)"', union.group(1))) if union else set()
    if not declaradas or set(hojas) != declaradas:
        raise AssertionError("no se entiende la lista de secciones de panel/secciones.tsx; sin leer: "
                             f"{sorted(declaradas ^ set(hojas))}")
    return hojas, grupos, list(hojas)


def ficheros_de_ajustes():
    """Los JSON de la configuración de usuario que nombra el código del shell (secretos aparte)."""
    nombres = set()
    for f in (RAIZ / "ags").rglob("*.ts*"):
        if "node_modules" not in f.parts and "@girs" not in f.parts:
            nombres |= set(re.findall(r"(gigishell/[\w-]+\.json|power-save/config\.json)", f.read_text()))
    return sorted(n for n in nombres if "creds" not in n)


# ── La jaula ─────────────────────────────────────────────────────────────────
def poner_espias():
    """Delante de todo en el PATH: apunta lo que lanza el shell (no lo que lanzan los tests) y sigue."""
    carpeta = Path("/tmp/espias")
    carpeta.mkdir()

    def guion(nombre, cuerpo):
        (carpeta / nombre).write_text("#!/bin/sh\n" + cuerpo)
        (carpeta / nombre).chmod(0o755)

    for nombre in ESPIADAS:
        real = shutil.which(nombre)
        if not real:  # lo que no está instalado sigue sin estar
            continue
        apunte = f'read -r padre < /proc/$PPID/comm\ncase $padre in gjs*) echo "{nombre} $*" >> {APUNTES};; esac\n'
        # El `systemctl` de la jaula no contesta nada; a `is-active` uno real siempre responde.
        if nombre == "systemctl":
            apunte += 'case "$1" in is-active) echo inactive; exit 3;; esac\n'
        guion(nombre, apunte + f'exec {real} "$@"\n')
    guion("pkexec", f'echo "pkexec $*" >> {APUNTES}\nexit 126\n')  # como cancelar la contraseña
    os.environ["PATH"] = f"{carpeta}:{os.environ['PATH']}"


def setUpModule():
    global e, w, shell, casa
    e = Escritorio()
    casa = e.casa / ".config"
    e.arrancar_fondos()
    poner_espias()
    camara = casa / "gigishell/camara.json"
    # Sin acceso a cámaras físicas, una cámara recordada hace visible la sección.
    camara.parent.mkdir(parents=True, exist_ok=True)
    camara.unlink(missing_ok=True)
    camara.write_text(json.dumps({"version": 1, "preferida": None, "dispositivos": {
        "ejemplo": {"nombre": "Cámara de ejemplo", "controles": {"brightness": 10}}}}))
    shell = e.arrancar_shell()
    w = Widgets("Ajustes", e)


def tearDownModule():
    if e:
        e.cerrar()


def parar_shell():
    subprocess.run(["ags", "quit"], capture_output=True, timeout=10)
    if not esperar(lambda: shell.poll() is not None, 15):
        shell.kill()
        shell.wait()
    esperar(lambda: not any("ags.js" in o for o in procesos()), 15)


def arrancar_shell():
    global shell
    shell = e.arrancar_shell()
    time.sleep(4)  # los `init*` de fondo de app.ts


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
        orden = b" ".join(args[:4]).decode(errors="replace").strip()
        if orden and not orden.startswith("/usr/lib/"):
            cuenta[orden] += 1
    return cuenta


def abierto():
    return "settings-panel" in e.capas()


def lanzados():
    return APUNTES.read_text().splitlines() if APUNTES.exists() else []


class Caso(unittest.TestCase):
    """Cada prueba deja la configuración y el shell como los encontró."""

    errores_que_cuentan = ERRORES

    def setUp(self):
        e.vaciar()
        if abierto():
            e.pulsar("Escape")
        self.assertTrue(esperar(lambda: not abierto()), "Ajustes ya estaba abierto")
        self.copia = Path("/tmp/copia-config")
        shutil.rmtree(self.copia, ignore_errors=True)
        for nombre in ("gigishell", "power-save"):
            if (casa / nombre).is_dir():
                shutil.copytree(casa / nombre, self.copia / nombre, symlinks=True)
        self.antes = procesos()
        self.marca = len(e.registro("ags"))
        self.reiniciado = False
        self.esperados = []  # líneas del registro que la prueba provoca a propósito
        self.addCleanup(self.cerrar_limpio)

    def cerrar_limpio(self):
        try:
            if abierto():
                e.pulsar(ATAJO)
            self.assertTrue(esperar(lambda: not abierto()), "Ajustes no se cierra")
            e.vaciar()
            if not self.reiniciado:
                sobran = lambda: procesos() - self.antes
                self.assertTrue(esperar(lambda: not sobran(), 60),
                                f"al cerrar Ajustes siguen en marcha: {dict(sobran())}")
            errores = [x for x in e.registro("ags")[self.marca:].splitlines()
                       if self.errores_que_cuentan.search(x) and not any(y in x for y in self.esperados)]
            self.assertEqual(errores, [], "el shell ha registrado errores")
        finally:
            if self.reiniciado:  # la memoria del shell ya no es la de tus ajustes: se arranca de nuevo
                parar_shell()
            for nombre in ("gigishell", "power-save"):
                permitir(casa / nombre)
                shutil.rmtree(casa / nombre, ignore_errors=True)
                if (self.copia / nombre).is_dir():
                    shutil.copytree(self.copia / nombre, casa / nombre, symlinks=True)
            if self.reiniciado:
                arrancar_shell()

    def reiniciar(self, preparar=None):
        """Para el shell, deja que `preparar` toque la configuración y lo vuelve a arrancar."""
        self.reiniciado = True
        parar_shell()
        if preparar:
            preparar()
        errores = lambda desde: [x for x in e.registro("ags")[desde:].splitlines() if self.errores_que_cuentan.search(x)]
        antes, marca = errores(self.marca), len(e.registro("ags"))
        try:
            arrancar_shell()
        finally:
            self.marca = len(e.registro("ags"))  # aunque falle: que el caso siguiente no herede sus errores
        self.assertEqual(antes + [x for x in errores(marca) if not RUIDO_DE_ARRANQUE.search(x)], [],
                         "errores al reiniciar el shell")

    # ── Abrir, cerrar y moverse ──────────────────────────────────────────────
    def abrir(self):
        e.pulsar(ATAJO)
        self.assertTrue(esperar(abierto), "Ajustes no se abre")
        self.assertTrue(w.hay("Ajustes"), "la ventana se abre sin navegación")

    def cerrar(self, como="Escape"):
        e.pulsar(como)
        self.assertTrue(esperar(lambda: not abierto()), f"Ajustes no se cierra con {como}")

    camara_puede_faltar = False

    def hay_destino(self, ident):
        hojas, grupos, _ = navegacion()
        hoja = "{} {}".format(*hojas[ident])
        if not w.buscar(hoja):
            for icono, rotulo, hijos in grupos:
                if ident in hijos and w.buscar(f"{icono} {rotulo} ▸"):  # si ya está desplegado, «▾»
                    w.pulsar(f"{icono} {rotulo} ▸")
        return bool(esperar(lambda: w.buscar(hoja), 3))

    def ir(self, ident):
        """Pulsa el destino en la navegación, desplegando antes su grupo."""
        hojas, grupos, _ = navegacion()
        hoja = "{} {}".format(*hojas[ident])
        if not w.buscar(hoja):
            for icono, rotulo, hijos in grupos:
                if ident in hijos:
                    w.pulsar(f"{icono} {rotulo} ▸")
        w.Atspi.Action.do_action(w._uno(hoja, "button", 0, None, 8), 0)

    def contenido(self, ident):
        """Los textos de la sección abierta (lo que hay bajo su título), o None si no es esa."""
        rotulo = navegacion()[0][ident][1]
        items = w.todos()
        for i in range(len(items) - 1):
            if items[i][0] == "label" and items[i][1] == rotulo and items[i + 1][0] == "scroll pane":
                return [t for r, t, _ in items[i + 2:] if r == "label" and any(c.isalpha() for c in t)]
        return None

    def pintada(self, ident):
        aviso = json.loads(leer("ags/textos/ajustes/general.json"))["panel"]["noCargado"]
        textos = esperar(lambda: (lambda t: t if t and len(t) > 1 else None)(self.contenido(ident)), 10)
        self.assertTrue(textos, f"{ident}: no pinta contenido; se lee {w.textos()[-30:]}")
        self.assertNotIn(aviso, w.textos(), f"{ident}: aviso de sección rota")

    def recorrer(self):
        """Todas las secciones, una tras otra, con el panel abierto."""
        for ident in navegacion()[2]:
            with self.subTest(seccion=ident):
                # Sin cámara ni un camara.json que recuerde alguna, el destino no existe.
                if ident == "camera" and self.camara_puede_faltar and not self.hay_destino(ident):
                    continue
                self.ir(ident)
                self.pintada(ident)
                time.sleep(0.5)  # lo que carga después de pintar
                registro = e.registro("ags")
                errores = [x for x in registro[self.marca:].splitlines() if self.errores_que_cuentan.search(x)]
                self.marca = len(registro)  # contados: que no se repitan en lo que venga después
                self.assertEqual(errores, [], f"{ident}: errores al abrirla")

    # ── Controles ────────────────────────────────────────────────────────────
    def interruptor(self, titulo):
        """El interruptor que sigue a `titulo` en la sección abierta."""
        def hallado():
            visto = False
            for rol, texto, nodo in w.todos():
                visto = visto or (rol == "label" and texto == titulo)
                if visto and rol == "button" and w._medida(nodo) == INTERRUPTOR:
                    return nodo
        nodo = esperar(hallado, 8)
        self.assertTrue(nodo, f"no hay interruptor para «{titulo}»: {w.textos()[-40:]}")
        return nodo

    def alternar(self, ident, titulo):
        self.ir(ident)
        w.Atspi.Action.do_action(self.interruptor(titulo), 0)
        time.sleep(0.5)

    def json_de(self, nombre):
        ruta = casa / nombre
        try:
            return json.loads(ruta.read_text())
        except (OSError, ValueError):
            return None

    def hasta(self, condicion, mensaje, limite=10):
        self.assertTrue(esperar(condicion, limite), mensaje() if callable(mensaje) else mensaje)


def permitir(carpeta):
    for d, _, ficheros in os.walk(carpeta):
        os.chmod(d, 0o755)
        for f in ficheros:
            if not os.path.islink(os.path.join(d, f)):
                os.chmod(os.path.join(d, f), 0o600)


class Apertura(Caso):
    def test_abrir_y_cerrar_muchas_veces(self):
        for _ in range(10):
            self.abrir()
            self.cerrar(ATAJO)
        for _ in range(3):
            self.abrir()
            self.cerrar("Escape")

    def test_pulsar_fuera_cierra_y_dentro_no(self):
        for _ in range(3):
            self.abrir()
            e.entrada.mover(960, 540)
            e.pulsar("mouse:272")
            time.sleep(0.6)
            self.assertTrue(abierto(), "un clic dentro de la lámina la cierra")
            e.entrada.mover(40, 540)
            e.pulsar("mouse:272")
            self.assertTrue(esperar(lambda: not abierto()), "un clic fuera no la cierra")

    def test_abrir_y_cerrar_a_toda_velocidad(self):
        # Cada respuesta confirma que el shell recibió el cambio sin esperar a
        # que pinte la ventana. El atajo se comprueba en las demás pruebas.
        for _ in range(21):
            respuesta = subprocess.run(["ags", "request", "toggle-settings"], capture_output=True,
                                       text=True, timeout=10)
            self.assertEqual((respuesta.returncode, respuesta.stdout.strip()), (0, "ok"), respuesta.stderr)
        self.assertTrue(esperar(abierto, 15), "tras 21 pulsaciones debería quedar abierta")
        self.assertTrue(w.hay("Ajustes"))
        self.pintada_la_que_haya()

    def pintada_la_que_haya(self):
        secciones = navegacion()[2]
        self.hasta(lambda: any(self.contenido(i) for i in secciones), lambda: f"abierta y vacía: {w.textos()}")

    def test_el_engranaje_de_ajustes_rapidos_la_abre_y_cierra_el_panel(self):
        e.pulsar("SUPER+M")
        self.hasta(lambda: "quick-settings" in e.capas(), "no se abren los ajustes rápidos")
        time.sleep(1)
        Widgets("Wi-Fi", e).pulsar("", medida=(32, 32))
        self.hasta(abierto, "el engranaje no abre Ajustes")
        self.hasta(lambda: "quick-settings" not in e.capas(), "los ajustes rápidos siguen abiertos debajo")

    def test_abrirla_cierra_los_demas_paneles(self):
        for atajo, capa in (("SUPER+M", "quick-settings"), (ORION, "orion")):
            with self.subTest(panel=capa):
                e.pulsar(atajo)
                self.hasta(lambda: capa in e.capas(), f"no se abre {capa}")
                time.sleep(0.8)
                self.abrir()
                self.hasta(lambda: capa not in e.capas(), f"{capa} sigue abierto debajo: {e.capas()}")
                self.cerrar()


class Secciones(Caso):
    def test_todas_pintan_contenido(self):
        self.abrir()
        self.recorrer()

    def test_las_pestanas_de_notificaciones(self):
        textos = json.loads(leer("ags/textos/ajustes/general.json"))["secciones"]
        self.abrir()
        self.ir("notifications")
        self.pintada("notifications")
        for pestana in ("Apps", textos["sistema"].split()[-1].capitalize(), "Detectadas", "Reglas", "General"):
            if not w.buscar(pestana):
                continue
            w.pulsar(pestana)
            self.pintada("notifications")
        self.assertTrue(w.buscar("Detectadas") and w.buscar("Reglas"), w.textos())

    def test_reabrir_vuelve_a_la_misma_seccion(self):
        self.abrir()
        self.ir("shortcuts")
        self.pintada("shortcuts")
        self.cerrar()
        self.abrir()
        self.pintada("shortcuts")

    def test_cerrar_mientras_cada_seccion_carga(self):
        self.abrir()
        for ident in navegacion()[2]:
            with self.subTest(seccion=ident):
                self.ir(ident)
                # Sin esperar a que termine de cargar. Con el atajo: GTK no atiende Escape durante el
                # cuarto de segundo en que el botón activado por accesibilidad sigue «pulsado».
                self.cerrar(ATAJO)
                self.abrir()

    def test_escape_la_cierra_desde_cada_seccion(self):
        self.abrir()
        for ident in navegacion()[2]:
            with self.subTest(seccion=ident):
                self.ir(ident)
                self.pintada(ident)
                time.sleep(0.4)
                self.cerrar("Escape")
                self.abrir()

    def test_cerrar_con_un_analisis_y_una_busqueda_en_marcha(self):
        for ident, boton in (("storage", "Volver a analizar"), ("updates", "Buscar actualizaciones")):
            with self.subTest(seccion=ident):
                self.abrir()
                self.ir(ident)
                if ident == "storage":  # recién abierta puede estar ya analizando sola
                    if not esperar(lambda: w.buscar(boton), 60):
                        boton = None
                if boton:
                    w.Atspi.Action.do_action(w._uno(boton, "button", 0, None, 8), 0)
                self.cerrar()

    def test_con_el_panel_cerrado_no_queda_ningun_sondeo(self):
        def ventana():
            APUNTES.write_text("")
            time.sleep(35)  # cubre el reloj de 30 s de Pantallas
            return set(lanzados())

        self.reiniciar()  # un shell que no ha abierto Ajustes: lo que sondea él solo
        time.sleep(5)
        propios = ventana()
        self.abrir()
        self.recorrer()
        self.ir("display")
        time.sleep(3)
        self.cerrar()
        time.sleep(8)
        nuevos = ventana() - propios
        self.assertEqual(nuevos, set(), "con Ajustes cerrado se siguen lanzando órdenes que antes no se lanzaban")


class Guardado(Caso):
    """Se pulsa en la ventana, se mira el fichero, se reinicia el shell y se vuelve a mirar."""

    PREFS = "gigishell/preferences.json"
    SEGURIDAD = "gigishell/security.json"

    def de_fabrica(self):
        for nombre in (self.PREFS, self.SEGURIDAD, "gigishell/datetime.json"):
            (casa / nombre).parent.mkdir(parents=True, exist_ok=True)
            (casa / nombre).write_text("{}\n")

    def preferencias_puestas(self, esperado, fichero=PREFS):
        leido = lambda: {k: (self.json_de(fichero) or {}).get(k) for k in esperado}
        self.hasta(lambda: leido() == esperado, lambda: f"{fichero}: {leido()} en vez de {esperado}")

    def test_lo_pulsado_queda_en_disco_y_sobrevive_al_reinicio(self):
        self.reiniciar(self.de_fabrica)
        self.abrir()
        self.alternar("comportamiento", "Ocultar la barra automáticamente")
        self.alternar("comportamiento", "Iniciar el volumen silenciado")
        self.ir("diseno")
        w.pulsar("Grafito")
        self.ir("datetime")
        w.pulsar("12 h")
        self.alternar("datetime", "Segundos en el reloj de la barra")
        self.alternar("supervision", "Monitor de temperatura")
        self.alternar("clipboard", "Limpiar al reiniciar el sistema")
        self.alternar("orion", "Abrir Orion en Aplicaciones")
        self.alternar("games", "Detectar juegos en marcha")
        self.alternar("monitoring", "OOM Killer")
        cambiado = {"barAutoHide": False, "startupVolumeMuted": True, "fondoShell": "grafito", "timeFormat": "12h",
                    "relojBarraSegundos": True, "tempMonitor": False, "limpiezaPortapapelesAlIniciar": True,
                    "orionAppsDefault": True, "escanerJuegos": False}
        self.preferencias_puestas(cambiado)
        self.preferencias_puestas({"oomKiller": False, "kernelPanic": True}, self.SEGURIDAD)
        self.cerrar()

        self.reiniciar()
        self.abrir()
        # Guardar escribe todo lo que hay en memoria: lo que no se hubiera leído volvería a fábrica.
        self.alternar("supervision", "Monitor de batería")
        self.alternar("monitoring", "Kernel panic")
        self.preferencias_puestas({**cambiado, "batteryMonitor": False})
        self.preferencias_puestas({"oomKiller": False, "kernelPanic": False}, self.SEGURIDAD)
        # Y el interruptor parte de lo guardado: una pulsación lo devuelve a fábrica.
        self.alternar("comportamiento", "Ocultar la barra automáticamente")
        self.alternar("monitoring", "OOM Killer")
        self.preferencias_puestas({"barAutoHide": True})
        self.preferencias_puestas({"oomKiller": True}, self.SEGURIDAD)

    def test_una_ruta_de_servicio_se_guarda_y_se_puede_quitar(self):
        rutas = "gigishell/rutas-servicios.json"
        (casa / rutas).write_text('{"kde": "/a"}\n')
        textos = json.loads(leer("ags/textos/ajustes/rutas.json"))
        self.abrir()
        self.ir("rutas")
        self.assertTrue(w.hay(textos["descripcion"]))
        w.escribir("/a", "etc/x")
        self.assertTrue(w.hay(textos["noAbsoluta"]))
        self.assertEqual(self.json_de(rutas), {"kde": "/a"})
        w.escribir("etc/x", "/opt/mi kde")
        self.hasta(lambda: self.json_de(rutas) == {"kde": "/opt/mi kde"}, lambda: f"{self.json_de(rutas)}")
        self.assertTrue(w.hay(textos["ausente"]))
        self.cerrar()
        self.reiniciar()
        self.abrir()
        self.ir("rutas")
        self.assertTrue(w.hay(textos["descripcion"]))
        w.escribir("/opt/mi kde", "")
        self.hasta(lambda: self.json_de(rutas) == {}, "vaciar el campo no vuelve a detectar")

    def test_cambiar_de_idioma_llega_hasta_lo_que_abre_hyprland(self):
        lista = subprocess.run(["locale", "-a"], check=True, capture_output=True, text=True, timeout=20).stdout.split()
        generados = {locale.lower().replace("utf-8", "utf8") for locale in lista}
        posibles = {"en_us.utf8": ("en_US.UTF-8", "Inglés (US)"), "es_es.utf8": ("es_ES.UTF-8", "Español (ES)")}
        hay = [v for k, v in posibles.items() if k in generados]
        if not hay:
            self.skipTest("ni en_US ni es_ES generados en este equipo")
        idioma, rotulo = hay[0]
        sin_generar = next((v for k, v in (("fr_fr.utf8", ("fr_FR.UTF-8", "Francés (FR)")),
                                           ("de_de.utf8", ("de_DE.UTF-8", "Alemán (DE)"))) if k not in generados), None)
        self.reiniciar(self.de_fabrica)
        self.abrir()

        def elegir(nombre):
            self.ir("language")
            self.pintada("language")
            actual = lambda: [n for r, t, n in w.todos() if r == "button" and t.endswith("\U000f0140")]
            self.hasta(actual, "no hay selector de idioma")
            w.Atspi.Action.do_action(actual()[0], 0)
            w.pulsar(nombre)

        APUNTES.write_text("")
        elegir(rotulo)
        self.hasta(lambda: (self.json_de("gigishell/datetime.json") or {}).get("locale") == idioma,
                   lambda: str(self.json_de("gigishell/datetime.json")))
        time.sleep(1)
        self.assertEqual([x for x in lanzados() if x.startswith("pkexec")], [],
                         "pide contraseña para un idioma ya generado")

        # Lo que lee ese fichero es gigishell/env.lua: lo que Hyprland abra después sale en ese idioma.
        e.hypr("reload")
        time.sleep(2)
        marca = Path("/tmp/idioma")
        e.evaluar("hl.dispatch(hl.dsp.exec_cmd([[sh -c 'echo \"$LANG $LC_ALL\" > /tmp/idioma']]))")
        self.hasta(lambda: marca.exists() and marca.read_text().split() == [idioma, idioma],
                   lambda: f"Hyprland no aplica el idioma: {marca.read_text() if marca.exists() else 'sin escribir'}")

        if sin_generar:
            elegir(sin_generar[1])
            self.hasta(lambda: any(x.startswith("pkexec") and "locale-gen" in x and sin_generar[0] in x
                                   for x in lanzados()), lambda: f"no genera el idioma: {lanzados()[-5:]}")
            self.esperados.append("[datetime] locale-gen")  # la contraseña «cancelada»


def torcer(valor):
    """Los mismos datos con los tipos cambiados."""
    if isinstance(valor, dict):
        return {k: torcer(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return {"0": [torcer(v) for v in valor]}
    if isinstance(valor, bool):
        return "si"
    if isinstance(valor, (int, float)):
        return "9"
    return 7 if isinstance(valor, str) else "x"


def agujerear(valor):
    """La misma forma por fuera, con huecos y tipos cambiados dentro."""
    if isinstance(valor, dict):
        return {k: agujerear(v) if isinstance(v, (dict, list)) else None for k, v in valor.items()}
    if isinstance(valor, list):
        return [None, 7, "x"] + [agujerear(v) for v in valor]
    return None


class JsonEstropeado(Caso):
    """Con todos los JSON de la configuración rotos a la vez, el shell arranca y Ajustes se usa."""

    errores_que_cuentan = ROTURAS
    camara_puede_faltar = True
    PREFS = "gigishell/preferences.json"

    def estropear(self, contenido):
        """`contenido`: texto para todos, o función que transforma lo que cada uno tenía."""
        for nombre in ficheros_de_ajustes():
            ruta = casa / nombre
            ruta.parent.mkdir(parents=True, exist_ok=True)
            if not callable(contenido):
                ruta.write_text(contenido)
                continue
            actual = self.json_de(nombre)
            ruta.write_text(json.dumps(contenido(actual if actual is not None else
                                                 {"version": 1, "dispositivos": {"a": {}}, "apps": ["a"]})))

    def probar(self, contenido):
        self.reiniciar(lambda: self.estropear(contenido))
        self.assertIsNone(shell.poll(), "el shell no sigue vivo")
        self.abrir()
        self.recorrer()

    def guarda(self):
        """Pulsar un interruptor sigue dejando un fichero que se puede leer."""
        self.alternar("supervision", "Monitor de temperatura")
        self.hasta(lambda: isinstance((self.json_de(self.PREFS) or {}).get("tempMonitor"), bool),
                   lambda: f"no se guarda: {(casa / self.PREFS).read_text()[:300]!r}")

    def test_a_medio_escribir(self):
        self.probar('{"trayBar": false, ')
        self.guarda()
        self.assertTrue(list((casa / "gigishell/copias-de-seguridad").glob("preferences.json.*")),
                        "lo que no se entendía se ha perdido sin copia")

    def test_vacios(self):
        self.probar("")
        self.guarda()

    def test_otra_cosa_que_un_objeto(self):
        for contenido in ("null", "[1, 2]"):
            with self.subTest(contenido=contenido):
                self.probar(contenido)
                self.guarda()
                self.cerrar()

    def test_con_los_tipos_cambiados(self):
        self.probar(torcer)
        antes = (casa / self.PREFS).read_text()
        self.alternar("supervision", "Monitor de temperatura")
        time.sleep(1)
        self.assertEqual((casa / self.PREFS).read_text(), antes, "ha pisado lo que se puso a mano")

    def test_con_huecos_dentro(self):
        self.probar(agujerear)

    def test_de_solo_lectura(self):
        def bloquear():
            for carpeta in ("gigishell", "power-save"):
                for d, _, ficheros in os.walk(casa / carpeta, topdown=False):
                    for f in ficheros:
                        if not os.path.islink(os.path.join(d, f)):
                            os.chmod(os.path.join(d, f), 0o400)
                    os.chmod(d, 0o500)

        self.reiniciar(bloquear)
        antes = (casa / self.PREFS).read_text() if (casa / self.PREFS).exists() else None
        self.abrir()
        self.recorrer()
        self.alternar("supervision", "Monitor de temperatura")
        self.alternar("monitoring", "OOM Killer")
        self.ir("diseno")
        w.pulsar("Grafito")
        self.pintada("diseno")
        self.assertIsNone(shell.poll())
        self.assertEqual((casa / self.PREFS).read_text() if (casa / self.PREFS).exists() else None, antes)


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags", "awww",
                                 "locale"), requiere_atspi=True)
    probar_grupos(("JsonEstropeado.test_a_medio_escribir", "JsonEstropeado.test_con_huecos_dentro",
                   "JsonEstropeado.test_de_solo_lectura"), ("JsonEstropeado",))
