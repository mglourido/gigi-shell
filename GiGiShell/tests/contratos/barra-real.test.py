#!/usr/bin/env python3
"""La barra con el shell de verdad, en un Hyprland sin pantalla (`_jaula_hyprland.py`): cada widget que
monta `Barra.tsx`, sus desplegables, sus interruptores de Ajustes, el autoocultado y los límites.

Los servicios del sistema (red, batería, discos, Bluetooth) son los de este equipo, vistos en solo
lectura; la batería, los USB, Spotify y el micrófono simulados están en `barra-dispositivos-real.test.py`.
Aquí no se salta nada: un programa o paquete que falte, falla. Cada prueba exige que la barra quede sola, sin procesos nuevos y sin
errores en el registro del shell.

Uso: `python3 tests/contratos/barra-real.test.py [Clase.test_...]`."""

import ast
import collections
import importlib.util
import json
import os
import re
import runpy
import shutil
import signal
import subprocess
import time
import unittest
from pathlib import Path

from _accesibilidad import Widgets
from _jaula_hyprland import Escritorio, ejecutar_en_jaula, esperar, probar_grupos
from comun import RAIZ, leer, sin_comentarios_ts

# Las ayudas de Ajustes (navegar, hallar un interruptor, contar procesos) son las de su contrato.
_espec = importlib.util.spec_from_file_location("ajustes_real", Path(__file__).with_name("ajustes-real.test.py"))
ajustes = importlib.util.module_from_spec(_espec)
_espec.loader.exec_module(ajustes)

# Lo que no es del shell ni de la barra: el fondo, la mascota y las tarjetas de notificación.
AJENAS = ("awww-daemon", "gigishell-mascotas", "notification-popups")
BARRA = [("gtk4-layer-shell", 39)]
ZONA_DE_REVELADO = [("gtk4-layer-shell", 1)]
MENU_ENERGIA = ("gtk4-layer-shell", 1080)
PETICIONES = {"quick-settings": "toggle-quicksettings", "notification-panel": "toggle-notifications",
              "calendar-panel": "toggle-calendar", "gtk4-layer-shell": "toggle-power-menu"}
CENTRO = (960, 700)

ARCH, ENERGIA, TECLADO = "\U000f08c7", "\U000f0425", "\U000f030c"
ALARMA, MANTENER_DESPIERTO, AHORRO, JUEGO = "\U000f0020", "\U000f0176", "\U000f032a", "\U000f02b4"
CAPTURA, CAMARA, GESTOS = "\U000f044a", "\U000f0100", "\U000f1104"
KERNEL, GPU, VIGILADO = "\uf17c", "\U000f08ae", "\U000f0026"
CABLE, BLUETOOTH, USB, SPOTIFY = "\U000f0200", "\U000f00b1", "\U000f0553", "\U000f04c7"
MICROS = ("\U000f036c", "\U000f036d")
AVISOS = ("\U000f009a", "\U000f009c", "\U000f0a91")  # sin leer, leídas, no molestar
CPU, DESBORDAR = "\U000f0ee0", "\uf054"
VOLUMEN = ("\U000f057e", "\U000f0580", "\U000f057f", "\U000f075f", "\U000f02cb")

e = w = panel = shell = cfg = None
ARRANQUE = ""        # el registro del primer arranque
SIN_SHELL = None     # los procesos de la jaula antes de arrancar el shell


def rompe(*ficheros):
    return f"Rompería: {', '.join('ags/' + f for f in ficheros)}"


# ── El equipo ────────────────────────────────────────────────────────────────
def orden(*args, limite=15):
    return subprocess.run(args, capture_output=True, text=True, timeout=limite).stdout.strip()


def del_bus(*args):
    """Una lectura del bus del sistema, el mismo que ve el shell."""
    salida = orden("busctl", "--system", "--json=short", *args)
    return json.loads(salida)["data"] if salida else None


def exigir_servicios(prueba):
    prueba.assertTrue(e.bus_real, "no se ha podido abrir el bus del sistema en solo lectura (xdg-dbus-proxy): "
                      "la jaula no ve los servicios del equipo")


def hay_bateria():
    return del_bus("get-property", "org.freedesktop.UPower", "/org/freedesktop/UPower/devices/DisplayDevice",
                   "org.freedesktop.UPower.Device", "IsPresent") is True


def bluetooth_encendido():
    objetos = del_bus("call", "org.bluez", "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects")
    return any(i.get("org.bluez.Adapter1", {}).get("Powered", {}).get("data")
               for i in (objetos[0] if objetos else {}).values())


def red_conectada():
    """«cable», «wifi» o None, como la elige la barra (el cable manda)."""
    lineas = orden("nmcli", "-t", "-f", "TYPE,STATE", "device").splitlines()
    conectados = {l.split(":")[0] for l in lineas if l.split(":", 1)[-1].startswith("connected")}
    return "cable" if "ethernet" in conectados else "wifi" if "wifi" in conectados else None


def discos_usb():
    datos = json.loads(orden("lsblk", "-J", "-d", "-o", "NAME,TRAN") or "{}")
    return [d["name"] for d in datos.get("blockdevices", []) if d.get("tran") == "usb"]


def volumen():
    """(volumen de 0 a 1, silenciado) de la salida de la jaula."""
    texto = orden("wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@")
    return float(texto.split()[1]), "MUTED" in texto


def actualizaciones_de_ejemplo():
    """El `updates.json` que escribe el monitor, con paquetes y versiones de este equipo."""
    instalados = dict(l.split(" ", 1) for l in orden("pacman", "-Q").splitlines()) if shutil.which("pacman") else {}

    def pendiente(patron, reserva):
        nombre = next((n for n in sorted(instalados) if re.fullmatch(patron, n)), reserva)
        return [{"name": nombre, "from": instalados.get(nombre, "1.0-1"), "to": "99.0-1"}]

    return {"checkedAt": int(time.time()), "distro": "arch", "updateCmd": "true", "system": 2,
            "kernel": pendiente(r"linux(-cachyos|-lts|-zen)?", "linux"), "gpu": pendiente(r"mesa|nvidia.*", "mesa"),
            "watched": pendiente("bash", "bash"), "systemSample": ["coreutils", "jq"]}


# ── La barra ─────────────────────────────────────────────────────────────────
class EnLaBarra(Widgets):
    """Solo la ventana de la barra (la de 39 px de alto) y lo que cuelga de ella."""

    def todos(self):
        escritorio = self.Atspi.get_desktop(0)
        escritorio.clear_cache()
        for i in range(escritorio.get_child_count()):
            app = escritorio.get_child_at_index(i)
            for j in range(app.get_child_count() if app else 0):
                ventana = app.get_child_at_index(j)
                try:
                    r = ventana.get_extents(self.Atspi.CoordType.WINDOW)
                except Exception:  # la ventana puede irse mientras se mira
                    continue
                if r.width > 1000 and 30 < r.height <= 45:
                    return list(self._andar(ventana))
        return []


def capas():
    datos = e.hypr("layers") or {}
    return sorted((c["namespace"], c["h"]) for m in datos.values() for n in m["levels"].values() for c in n
                  if c["namespace"] not in AJENAS)


def capa(nombre):
    for m in (e.hypr("layers") or {}).values():
        for nivel in m["levels"].values():
            for c in nivel:
                if c["namespace"] == nombre:
                    return c


def barra_a_la_vista():
    return any(c["namespace"] == "gtk4-layer-shell" and c["h"] == 39 and c["y"] == 0
               for m in (e.hypr("layers") or {}).values() for n in m["levels"].values() for c in n)


def nodos(texto, rol=None):
    return [n for r, t, n in w.todos() if t == texto and (rol is None or r == rol)]


def se_ve(texto):
    return bool(nodos(texto))


def centro(nodo):
    r = nodo.get_extents(w.Atspi.CoordType.WINDOW)
    return r.x + r.width // 2, r.y + r.height // 2


def raton(punto, boton="mouse:272", pausa=0.8):
    e.entrada.mover(*punto)
    time.sleep(0.15)
    e.pulsar(boton)
    time.sleep(pausa)


def apartar(pausa=0.9):
    e.entrada.mover(*CENTRO)
    time.sleep(pausa)


def accion(nodo):
    w.Atspi.Action.do_action(nodo, 0)
    time.sleep(0.6)


def reloj():
    return next((n for r, t, n in w.todos() if r == "button" and re.match(rf"(\W+ )?\d{{1,2}}:\d\d", t)), None)


def capsula():
    """El botón de la derecha que junta los indicadores y abre los ajustes rápidos."""
    return next((n for r, t, n in w.todos() if r == "button" and any(g in t for g in VOLUMEN)), None)


def en_capsula():
    """Un punto de la cápsula que no es el icono de volumen (que tiene su propio clic)."""
    r = capsula().get_extents(w.Atspi.CoordType.WINDOW)
    return r.x + 8, r.y + r.height // 2


def iconos_de_app():
    """Los botones de app de las pastillas: sin texto y con su icono, a la izquierda del centro."""
    return [n for r, t, n in w.todos() if r == "button" and t == ""
            and n.get_extents(w.Atspi.CoordType.WINDOW).x < 900]


def icono_de_volumen():
    return next((n for r, t, n in w.todos() if r == "button" and t in VOLUMEN), None)


def escritorios():
    """Los números de las pastillas de escritorio, en orden."""
    return [t for r, t, _ in w.todos() if r == "button" and t.isdigit()]


def notificaciones():
    return next((n for r, t, n in w.todos() if r == "button" and t.split(" ")[0] in AVISOS), None)


def en_la_bandeja():
    return [n for r, _, n in w.todos() if r == "toggle button"]


# Lo que levantan D-Bus o las librerías y no es del shell: gamemoded al registrarse el modo gaming, el bus
# de accesibilidad y los cargadores de imágenes de GTK (glycin, cada uno en su bwrap).
SERVICIOS_AJENOS = ("gamemoded -d", "accessibility.conf", "bwrap --unshare-all --die-with-parent --chdir")


def procesos():
    return collections.Counter({o: n for o, n in ajustes.procesos().items()
                                if not any(a in o for a in SERVICIOS_AJENOS)})


def procesos_con(texto):
    return [o for o in procesos() if texto in o]


def detener(guion):
    """Para, dentro de la jaula, un monitor que el shell ha dejado en marcha porque su ajuste está encendido."""
    subprocess.run(["pkill", "-f", guion], capture_output=True)
    esperar(lambda: not procesos_con(guion), 10)


def clic_dentro(punto):
    """El panel pide el teclado al entrar el puntero: se entra, se espera a que lo tenga y se pulsa."""
    e.entrada.mover(punto[0], punto[1] - 6)
    time.sleep(0.5)
    raton(punto, pausa=0.6)


def preferencia(clave):
    try:
        return json.loads((cfg / "preferences.json").read_text()).get(clave, True)
    except (OSError, ValueError):
        return True


def escribir(nombre, datos):
    (cfg / nombre).write_text(datos if isinstance(datos, str) else json.dumps(datos))


def parar_shell():
    subprocess.run(["ags", "quit"], capture_output=True, timeout=10)
    if not esperar(lambda: shell.poll() is not None, 15):
        shell.kill()
        shell.wait()


def arrancar_shell():
    global shell
    shell = e.arrancar_shell()
    time.sleep(3)  # los `init*` de fondo de app.ts


def setUpModule(antes_del_shell=lambda escritorio: None):
    global e, w, panel, shell, cfg, ARRANQUE, SIN_SHELL
    e = Escritorio()
    cfg = e.casa / ".config/gigishell"
    cfg.mkdir(parents=True, exist_ok=True)
    preparar_configuracion()
    antes_del_shell(e)  # lo usa el contrato de dispositivos para poner sus falsos
    e.arrancar_fondos()
    SIN_SHELL = procesos()
    arrancar_shell()
    ARRANQUE = e.registro("ags")
    w = EnLaBarra(ENERGIA, e)
    ajustes.e, ajustes.casa, ajustes.w = e, e.casa / ".config", Widgets("Ajustes", e)
    panel = ajustes.Caso("ir")


def preparar_configuracion():
    """Tus ajustes, con la barra fija y sin avisos ni estados heredados: cada prueba pone los suyos."""
    try:
        preferencias = json.loads((cfg / "preferences.json").read_text())
    except (OSError, ValueError):
        preferencias = {}
    # Lo que hace falta encendido para probarlo, lo tengas como lo tengas.
    escribir("preferences.json", {**preferencias, "barAutoHide": False, "workspacesBar": True, "workspacePreview": True,
                                  "escanerJuegos": True})
    escribir("tray-apps.json", {"known": [], "hidden": [], "overflowAt": 2})
    escribir("reloj.json", {"version": 1, "alarmas": []})
    heredados = ["updates.json", "screencast.json", "camara-uso.json", "gestos-estado.json", "wakeup.json",
                 "notifications.json"]
    heredados += [f.name for f in cfg.glob("notif-*.json") if f.name not in ("notif-rules.json", "notif-sistema.json")]
    for nombre in heredados:
        (cfg / nombre).unlink(missing_ok=True)
    energia = e.casa / ".config/power-save/config.json"
    if energia.is_file():
        datos = json.loads(energia.read_text() or "{}")
        energia.write_text(json.dumps({**datos, "forcePowerSave": False}))


def tearDownModule():
    if e:
        e.cerrar()


class Caso(unittest.TestCase):
    """Empieza y acaba con la barra sola, sin procesos nuevos y sin errores."""

    errores_que_cuentan = ajustes.ERRORES

    def setUp(self):
        e.vaciar()
        apartar(0.3)
        self.assertTrue(esperar(lambda: capas() == BARRA), f"la barra no está sola al empezar: {capas()}")
        self.antes = procesos()
        self.marca = len(e.registro("ags"))
        self.propios = []
        self.esperados = []  # líneas del registro que la prueba provoca a propósito
        self.addCleanup(self.cerrar_limpio)

    def cerrar_limpio(self):
        abierto = []
        try:
            if ajustes.abierto():
                e.pulsar(ajustes.ATAJO)
            apartar()
            if not esperar(lambda: capas() == BARRA, 8):
                abierto = capas()
                for nombre, alto in abierto:
                    if (nombre, alto) not in BARRA + ZONA_DE_REVELADO and nombre in PETICIONES:
                        orden("ags", "request", PETICIONES[nombre])
        finally:
            for p in self.propios:
                self.matar(p)
            e.vaciar()
        self.assertEqual(abierto, [], f"al terminar quedan superficies abiertas. {rompe('estado/shell.tsx')}")
        sobran = lambda: procesos() - self.antes
        self.assertTrue(esperar(lambda: not sobran(), 25), f"quedan procesos en marcha: {dict(sobran())}")
        # El ruido de AstalHyprland no es solo de arranque: lo suelta cada vez que no queda ventana activa.
        errores = [x for x in e.registro("ags")[self.marca:].splitlines()
                   if self.errores_que_cuentan.search(x) and not ajustes.RUIDO_DE_ARRANQUE.search(x)
                   and not any(y in x for y in self.esperados)]
        self.assertEqual(errores, [], "el shell ha registrado errores")

    def lanzar(self, *args):
        p = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        self.propios.append(p)
        return p

    def matar(self, p):
        if p.poll() is None:
            os.killpg(p.pid, signal.SIGTERM)
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()

    def instalado(self, programa, *ficheros):
        self.assertTrue(shutil.which(programa), f"falta {programa}, que instala install.sh. {rompe(*ficheros)}")

    def hasta(self, condicion, mensaje, limite=8):
        self.assertTrue(esperar(condicion, limite), mensaje() if callable(mensaje) else mensaje)

    def con_fichero(self, nombre, datos):
        """Escribe un JSON de estado y lo quita al acabar la prueba."""
        escribir(nombre, datos)
        self.addCleanup(lambda: (cfg / nombre).unlink(missing_ok=True))

    def app_de_bandeja(self):
        self.instalado("blueman-applet", "modulos/barra/bandeja/BandejaSistema.tsx")
        p = self.lanzar("blueman-applet")
        self.hasta(lambda: len(en_la_bandeja()) >= 1, lambda: "blueman-applet no sale en la bandeja. "
                   + rompe("modulos/barra/bandeja/BandejaSistema.tsx"), 20)
        return p

    def avisar(self, titulo, cuerpo=""):
        self.instalado("notify-send", "modulos/barra/indicadores/notificaciones/BotonNotificaciones.tsx")
        orden("notify-send", titulo, cuerpo)
        self.hasta(notificaciones, "llega una notificación y no aparece su botón. "
                   + rompe("modulos/barra/indicadores/notificaciones/BotonNotificaciones.tsx"))

    def ventana(self, clase, titulo="ventana"):
        return self.lanzar("kitty", "--config", "NONE", "-o", "confirm_os_window_close=0", "--class", clase,
                           "--title", titulo, "sleep", "600")

    def abrir_juego(self):
        antes = len(nodos(JUEGO, "button"))
        self.ventana("steam_app_1234", "Juego")
        self.hasta(lambda: len(nodos(JUEGO, "button")) > antes, "se abre un juego y la barra no lo enseña. "
                   + rompe("modulos/barra/juegos/IndicadorJuegos.tsx", "servicios/juegos/deteccion.ts"), 12)


# ── Inventario: nada de lo que monta la barra se queda sin prueba ────────────
COMPONENTES = {
    "Reloj": "Desplegables.test_reloj_calendario_y_cronometro",
    "Funciones": "Desplegables.test_funciones_cpu_y_ram",
    "MenuFunciones": "Paneles.test_menu_de_funciones",
    "Escritorios": "Escritorios.test_pulsar_un_escritorio_cambia_a_el",
    "IndicadorJuegos": "Juegos.test_indicador_menu_y_pantalla_completa",
    "ReproduccionSpotify": "Spotify.test_pista_caratula_y_cierre",
    "BandejaSistema": "Bandeja.test_una_app_real_su_menu_y_su_salida",
    "Actualizaciones": "Desplegables.test_actualizaciones",
    "CapturaPantalla": "Indicadores.test_grabar_la_pantalla_de_verdad",
    "BotonNotificaciones": "Paneles.test_notificaciones",
    "Usb": "Desplegables.test_usb",
    "IndicadorModo": "Indicadores.test_modos_ahorro_y_gaming",
    "IndicadorMantenerDespierto": "Desplegables.test_funciones_mantener_despierto",
    "Bluetooth": "Arranque.test_los_indicadores_del_equipo",
    "Microfono": "Microfono.test_captura_silencio_y_fin",
    "Camara": "Indicadores.test_camara_y_gestos",
    "Gestos": "Indicadores.test_camara_y_gestos",
    "Red": "Arranque.test_los_indicadores_del_equipo",
    "Volumen": "Indicadores.test_volumen_rueda_y_silencio",
    "Bateria": "Bateria.test_aparece_y_desaparece",
    "Recursos": "Desplegables.test_funciones_cpu_y_ram",
    "BotonTecladoVirtual": "Indicadores.test_teclado_virtual",
    "BotonMenuEnergia": "Paneles.test_menu_de_energia",
}
INTERRUPTORES = {
    "barAutoHideEnabled": "Autoocultado.test_se_oculta_y_se_revela",
    "batteryBarEnabled": "Bateria.test_interruptor",
    "micIndicatorEnabled": "Microfono.test_interruptor",
    "networkBarEnabled": "Interruptores.test_red",
    "notificationBarEnabled": "Interruptores.test_notificaciones",
    "screencastIndicatorEnabled": "Interruptores.test_compartir_pantalla",
    "spotifyBarEnabled": "Spotify.test_interruptor",
    "trayBarEnabled": "Interruptores.test_bandeja",
    "workspacesBarEnabled": "Interruptores.test_escritorios",
    "updatesMonitorEnabled": "Interruptores.test_actualizaciones",
}
SIN_INDICADOR = {"fondoShell": "es el aspecto del fondo, no monta ni quita nada"}


class Inventario(unittest.TestCase):
    def sin_prueba(self, casos):
        # Las de los aparatos viven en su propio contrato: basta con leer sus nombres.
        arbol = ast.parse(Path(__file__).with_name("barra-dispositivos-real.test.py").read_text())
        aparatos = {f"{c.name}.{m.name}" for c in arbol.body if isinstance(c, ast.ClassDef)
                    for m in c.body if isinstance(m, ast.FunctionDef)}
        return [c for c in casos.values()
                if c not in aparatos and not hasattr(globals().get(c.split(".")[0]), c.split(".")[1])]

    def test_cada_widget_que_monta_la_barra_tiene_prueba(self):
        codigo = sin_comentarios_ts(leer("ags/modulos/barra/Barra.tsx"))
        # Todo lo que la barra importa de sus carpetas con nombre en mayúscula es un widget.
        importados = re.findall(r'^import ([^\n]*?) from "\./', codigo, re.M)
        montados = {n for linea in importados for n in re.findall(r"\b[A-Z]\w+", linea)}
        montados -= {"RanuraCondicionalBarra"}
        self.assertEqual(sorted(montados), sorted(COMPONENTES),
                         "Barra.tsx monta otra cosa: añade su caso aquí (o quita el que sobra)")
        self.assertEqual(self.sin_prueba(COMPONENTES), [])

    def test_cada_preferencia_de_la_barra_tiene_prueba(self):
        codigo = leer("ags/modulos/barra/Barra.tsx")
        importadas = re.search(r'import \{([^}]*)\} from "\.\./ajustes/preferences"', codigo)
        nombres = {n.strip() for n in importadas.group(1).split(",") if n.strip()}
        self.assertEqual(sorted(nombres), sorted([*INTERRUPTORES, *SIN_INDICADOR]),
                         "la barra depende de otras preferencias: añade su caso aquí")
        self.assertEqual(self.sin_prueba(INTERRUPTORES), [])

    def test_cada_icono_de_la_barra_tiene_fuente(self):
        self.assertTrue(shutil.which("fc-list"), "falta fontconfig: sin él no hay fuentes")
        ficheros = [*(RAIZ / "ags/modulos/barra").rglob("*.ts*"), RAIZ / "ags/servicios/juegos/iconos.ts"]
        glifos = {c: f for f in ficheros for c in sin_comentarios_ts(f.read_text())
                  if 0xE000 <= ord(c) <= 0xF8FF or ord(c) >= 0xF0000}
        self.assertGreater(len(glifos), 20, "no se han hallado los iconos en el código de la barra")
        sin_fuente = [f"U+{ord(c):X} ({f.relative_to(RAIZ)})" for c, f in sorted(glifos.items())
                      if not orden("fc-list", f":charset={ord(c):x}")]
        self.assertEqual(sin_fuente, [], "iconos que se verían como un cuadro: falta una Nerd Font (install.sh)")


class Arranque(Caso):
    def test_arranca_sin_errores(self):
        errores = [x for x in ARRANQUE.splitlines()
                   if ajustes.ERRORES.search(x) and not ajustes.RUIDO_DE_ARRANQUE.search(x)]
        self.assertEqual(errores, [], "errores al arrancar el shell")

    def test_una_barra_por_monitor_con_los_iconos_fijos(self):
        self.assertEqual(capas(), BARRA * len(e.hypr("monitors")))
        for nombre, hallado in (("logo de Arch", lambda: nodos(ARCH, "button")), ("reloj", reloj),
                                ("cápsula de ajustes rápidos", capsula), ("volumen", icono_de_volumen),
                                ("botón de energía", lambda: nodos(ENERGIA, "button"))):
            self.assertTrue(hallado(), f"falta {nombre} en la barra: {w.textos()}. {rompe('modulos/barra/Barra.tsx')}")
        self.assertTrue(re.search(r"\d\d?:\d\d", reloj().get_name()))
        self.assertEqual(bool(escritorios()), preferencia("workspacesBar"),
                         f"pastillas de escritorio frente a tus ajustes. {rompe('modulos/barra/escritorios')}")

    def test_no_sobra_ningun_indicador(self):
        for glifo, cual in ((ALARMA, "alarma"), (CAPTURA, "captura"), (CAMARA, "cámara"), (GESTOS, "gestos"),
                            (AHORRO, "ahorro"), (JUEGO, "juego"), (MANTENER_DESPIERTO, "mantener despierto"),
                            (KERNEL, "kernel"), (GPU, "drivers"), (VIGILADO, "paquete vigilado"), (CPU, "CPU/RAM"),
                            (SPOTIFY, "Spotify"), *((m, "micrófono") for m in MICROS)):
            self.assertFalse(se_ve(glifo), f"se ve el indicador de {cual} sin motivo")
        self.assertIsNone(notificaciones(), "hay botón de notificaciones sin ninguna notificación")
        self.assertEqual(en_la_bandeja(), [], "hay apps en la bandeja sin ninguna abierta")

    def test_los_indicadores_del_equipo(self):
        exigir_servicios(self)
        red = red_conectada() if preferencia("networkBar") else None
        self.hasta(lambda: se_ve(CABLE) == (red == "cable"),
                   f"red: conexión «{red}» y el icono de cable {'no ' if red == 'cable' else ''}se ve. "
                   + rompe("modulos/barra/indicadores/conectividad/Red.tsx"))
        encendido = bluetooth_encendido()
        self.assertEqual(se_ve(BLUETOOTH), encendido, f"Bluetooth encendido={encendido}, icono distinto. "
                         + rompe("modulos/barra/indicadores/conectividad/Bluetooth.tsx"))
        usb = discos_usb()
        self.assertEqual(se_ve(USB), bool(usb), f"discos USB: {usb}. {rompe('modulos/barra/indicadores/sistema/Usb.tsx')}")


# ── Paneles que se abren desde la barra ──────────────────────────────────────
class Paneles(Caso):
    def recorrer(self, punto, esperada, dentro):
        """Abre y cierra de todas las maneras el panel del botón en `punto`; `esperada` es su superficie."""
        abierto = lambda: any(esperada(n, h) for n, h in capas())
        abre = lambda: (raton(punto), self.hasta(abierto, f"no se abre pulsando su botón: {capas()}"))
        cierra = lambda como: self.hasta(lambda: not abierto(), f"no se cierra {como}: {capas()}")
        for _ in range(3):
            abre()
            raton(punto)
            cierra("volviendo a pulsar")
        for _ in range(2):
            abre()
            clic_dentro(dentro())
            self.assertTrue(abierto(), "un clic dentro, en un hueco, lo cierra")
            e.pulsar("Escape")
            cierra("con Escape")
            apartar()
        abre()
        e.entrada.mover(*dentro())
        time.sleep(0.5)
        apartar()
        cierra("al apartar el puntero")
        for pulsaciones in (8, 9):
            for _ in range(pulsaciones):
                raton(punto, pausa=0.03)
            time.sleep(1)
            if abierto():
                raton(punto)
            cierra(f"tras {pulsaciones} pulsaciones seguidas")

    def hueco_de(self, nombre, x, desde_abajo=8):
        c = capa(nombre)
        return x, c["y"] + c["h"] - desde_abajo

    def test_menu_de_funciones(self):
        self.recorrer(centro(nodos(ARCH, "button")[0]), lambda n, h: n == "functions-menu",
                      lambda: self.hueco_de("functions-menu", 55, 5))

    def test_calendario(self):
        self.recorrer(centro(reloj()), lambda n, h: n == "calendar-panel",
                      lambda: self.hueco_de("calendar-panel", 200, 40))

    def test_notificaciones(self):
        self.avisar("prueba de la barra")
        self.recorrer(centro(notificaciones()), lambda n, h: n == "notification-panel",
                      lambda: self.hueco_de("notification-panel", 1700, 20))
        icono = lambda: notificaciones().get_name().split(" ")[0]
        for esperado in (AVISOS[2], AVISOS[1]):
            raton(centro(notificaciones()), "mouse:273")
            apartar()
            self.hasta(lambda: (icono() == AVISOS[2]) == (esperado == AVISOS[2]),
                       "clic derecho no alterna «no molestar». "
                       + rompe("modulos/barra/indicadores/notificaciones/BotonNotificaciones.tsx"))
        self.assertEqual(capas(), BARRA, "el clic derecho ha abierto algo")

    def test_ajustes_rapidos(self):
        self.recorrer(en_capsula(), lambda n, h: n == "quick-settings",
                      lambda: self.hueco_de("quick-settings", 1570))

    def test_menu_de_energia(self):
        raton(centro(nodos(ENERGIA, "button")[0]))
        self.hasta(lambda: MENU_ENERGIA in capas(), "el botón de energía no abre su menú")
        menu = Widgets("Bloquear", e)
        acciones = [n for n in menu.buscar() if n.get_name() and n.get_name()[0] not in "0123456789"]
        acciones = [n for n in acciones if n.get_extents(w.Atspi.CoordType.WINDOW).width > 100]
        self.assertGreaterEqual(len(acciones), 2, f"el menú de energía no tiene acciones: {menu.textos()}")
        primera, segunda = (n.get_extents(w.Atspi.CoordType.WINDOW) for n in acciones[:2])
        # El hueco entre dos acciones: dentro del panel y sin pulsar ninguna.
        hueco = ((primera.x + primera.width + segunda.x) // 2, primera.y + primera.height // 2)
        raton((200, 800))
        self.hasta(lambda: capas() == BARRA, "un clic fuera no cierra el menú de energía")
        lanzadas = len(e.ordenes())
        self.recorrer(centro(nodos(ENERGIA, "button")[0]), lambda n, h: (n, h) == MENU_ENERGIA, lambda: hueco)
        energia = [o for o in e.ordenes()[lanzadas:] if re.search(r"poweroff|shutdown|hyprlock|suspend|reboot", o)]
        self.assertEqual(energia, [], "abrir y cerrar el menú ha ejecutado una acción de energía")

    def test_abrir_uno_cierra_el_anterior(self):
        self.avisar("prueba de la barra")
        ajustes_rapidos = ("quick-settings", en_capsula)
        botones = (ajustes_rapidos, ("notification-panel", lambda: centro(notificaciones())),
                   ("functions-menu", lambda: centro(nodos(ARCH, "button")[0])), ajustes_rapidos)
        abiertos = lambda: [n for n, h in capas() if (n, h) not in BARRA]
        for esperado, punto in botones:
            raton(punto())
            self.hasta(lambda: abiertos() == [esperado],
                       lambda: f"al abrir {esperado} queda {capas()}. {rompe('estado/shell.tsx')}")
        # El calendario convive con los demás a propósito (`estado/shell.tsx`); el de energía cierra todo.
        raton(centro(reloj()))
        self.hasta(lambda: "calendar-panel" in abiertos(), "el reloj no abre el calendario")
        raton(centro(nodos(ENERGIA, "button")[0]))
        self.hasta(lambda: MENU_ENERGIA in capas() and len(capas()) == 2,
                   lambda: f"el menú de energía no cierra lo demás: {capas()}")
        orden("ags", "request", "toggle-power-menu")


class Desplegables(Caso):
    def test_reloj_calendario_y_cronometro(self):
        # El cronómetro es lo que la pastilla del reloj añade detrás de su separador.
        sin_el = reloj().get_name().count("│")
        cronometro = lambda: reloj().get_name().split("│")[sin_el + 1:]
        punto = centro(reloj())
        raton(punto, "mouse:273")
        self.hasta(cronometro, f"clic derecho en el reloj no arranca el cronómetro: {w.textos()}. "
                   + rompe("modulos/barra/indicadores/tiempo/Reloj.tsx"))
        raton(punto, "mouse:273")
        antes = cronometro()
        time.sleep(2.2)
        self.assertEqual(cronometro(), antes, "el segundo clic derecho no para el cronómetro")
        self.assertEqual(capas(), BARRA, "el clic derecho ha abierto algo")

    def abrir_funciones(self):
        accion(nodos(ARCH, "button")[0])
        self.hasta(lambda: capa("functions-menu"), "el logo de Arch no abre su menú")
        menu = Widgets("Wake up", e)
        self.hasta(lambda: menu.textos(), "el menú de funciones está vacío")
        return menu

    def cerrar_funciones(self):
        accion(nodos(ARCH, "button")[0])
        self.hasta(lambda: not capa("functions-menu"), "el logo de Arch no cierra su menú")

    def test_funciones_cpu_y_ram(self):
        self.instalado("btop", "servicios/sistema/monitorRecursos.ts")
        self.esperados = ["Could not move child process into a systemd scope"]  # la jaula no tiene systemd
        menu = self.abrir_funciones()
        menu.pulsar("CPU / RAM OFF")
        self.hasta(lambda: se_ve(CPU), "activar CPU / RAM no monta su indicador. "
                   + rompe("modulos/barra/indicadores/sistema/Recursos.tsx"))
        self.cerrar_funciones()
        self.hasta(lambda: any(re.fullmatch(r"\d+%", t) for t in w.textos())
                   and any(re.fullmatch(r"[\d.]+G", t) for t in w.textos()), f"CPU y RAM sin cifras: {w.textos()}")
        punto = centro(nodos(CPU)[0])
        for _ in range(4):
            raton(punto)
            self.hasta(lambda: se_ve("Procesos top"), "el clic no abre los procesos")
            raton(punto)
            self.hasta(lambda: not se_ve("Procesos top"), "el segundo clic no cierra los procesos")
        raton(punto)
        apartar()
        e.entrada.mover(punto[0], punto[1])
        time.sleep(0.3)
        apartar()
        self.hasta(lambda: not se_ve("Procesos top"), "los procesos siguen abiertos al apartar el puntero")
        raton(punto, "mouse:273")
        self.hasta(lambda: any(v["class"] == "floating_terminal" for v in e.ventanas()),
                   "clic derecho no abre btop en kitty", 15)
        e.vaciar()
        apartar()
        self.abrir_funciones().pulsar("CPU / RAM ON")
        self.hasta(lambda: not se_ve(CPU), "desactivar CPU / RAM no quita el indicador")
        self.cerrar_funciones()

    def test_funciones_mantener_despierto(self):
        self.addCleanup(lambda: (cfg / "wakeup.json").unlink(missing_ok=True))
        # «Wake up» reinicia hypridle, que en la jaula no corría: se para al acabar.
        self.addCleanup(detener, "hypridle")
        self.esperados = ["[inhibidor-apagado] logind no concedió"]  # la jaula no puede inhibir en logind
        menu = self.abrir_funciones()
        menu.pulsar("Wake up OFF")
        self.hasta(lambda: se_ve(MANTENER_DESPIERTO), "activar «Wake up» no enseña su indicador. "
                   + rompe("modulos/barra/funciones/IndicadorMantenerDespierto.tsx"))
        estado = lambda opcion: next((t for t in menu.textos() if t in (f"{opcion} ON", f"{opcion} OFF")), None)
        for opcion in ("Pantalla", "Susp. falsa al vencer"):
            with self.subTest(opcion=opcion):
                for _ in range(2):
                    antes = estado(opcion)
                    menu.pulsar(antes)
                    self.hasta(lambda: estado(opcion) not in (None, antes), f"«{opcion}» no cambia al pulsarlo")
        # Inhibir el apagado necesita logind, que la jaula no deja tocar: tiene que volver a apagado solo.
        menu.pulsar("Bloquear apagado OFF")
        self.hasta(lambda: estado("Bloquear apagado") == "Bloquear apagado OFF",
                   "sin poder inhibir el apagado, el interruptor se queda encendido")
        menu.pulsar(next(t for t in menu.textos() if t.startswith("Wake up ")))
        self.hasta(lambda: not se_ve(MANTENER_DESPIERTO), "desactivar «Wake up» no quita su indicador")
        self.hasta(lambda: "Duración" not in menu.textos(), "las opciones siguen desplegadas")
        self.cerrar_funciones()

    def test_funciones_suspension_falsa(self):
        # La caché de tintes es otra tarea. Se precarga para que esta prueba de
        # bloqueo y desbloqueo no dependa de cuánto tarden en analizarse los fondos.
        fondos = runpy.run_path(str(RAIZ / "hypr/scripts/fondo-bloqueo.py"))
        tono, sat = fondos["TINTE_DEFECTO"]
        cache = fondos["TINTES"]
        anterior = cache.read_bytes() if cache.exists() else None
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps({ruta: {"mtime": os.stat(ruta).st_mtime, "tono": tono, "sat": sat}
                                     for ruta in fondos["archivos_disponibles"](fondos["DIRECTORIO"])}))
        self.addCleanup(lambda: cache.unlink(missing_ok=True) if anterior is None else cache.write_bytes(anterior))
        # El bloqueo de la jaula termina al momento, que es como desbloquear: aquí espera a que se le mate.
        bloqueo, pid = Path(shutil.which("hyprlock")), Path("/tmp/hyprlock.pid")
        original = bloqueo.read_text()
        bloqueo.write_text(f"#!/bin/sh\necho $$ > {pid}\nexec sleep 600\n")
        self.addCleanup(bloqueo.write_text, original)
        self.addCleanup(lambda: pid.unlink(missing_ok=True))
        # Al volver, el shell deja hypridle en marcha, que en la jaula no corría.
        self.addCleanup(detener, "hypridle")
        ficheros = rompe("modulos/barra/Barra.tsx", "servicios/energia/suspensionFalsa.ts")
        menu = self.abrir_funciones()
        try:
            menu.pulsar("Suspensión falsa OFF")
            self.hasta(lambda: not barra_a_la_vista(), f"la suspensión falsa no quita la barra. {ficheros}", 15)
            time.sleep(2)
            self.assertFalse(barra_a_la_vista(), "la barra vuelve sola durante la suspensión falsa")
        finally:
            if pid.exists():
                os.kill(int(pid.read_text()), signal.SIGTERM)  # desbloquear
            elif not barra_a_la_vista():
                orden("ags", "request", "toggle-suspension-falsa")
        self.hasta(barra_a_la_vista, f"al desbloquear la barra no vuelve. {ficheros}", 15)
        time.sleep(2)

    def test_actualizaciones(self):
        datos = actualizaciones_de_ejemplo()
        self.con_fichero("updates.json", datos)
        # Al final se mata la terminal y su salida con error se registra; que abra lo comprueba el `hasta` de abajo.
        self.esperados = ["[updates] no se pudo abrir la terminal"]
        fichero = "modulos/barra/indicadores/sistema/Actualizaciones.tsx"
        for glifo, clase, titulo in ((KERNEL, "kernel", "Actualización de kernel"),
                                     (GPU, "gpu", "Actualización de drivers de GPU"),
                                     (VIGILADO, "watched", "Actualización de paquete vigilado")):
            with self.subTest(aviso=clase):
                self.hasta(lambda: se_ve(glifo), f"updates.json trae {clase} y no hay icono. {rompe(fichero)}")
                punto = centro(nodos(glifo, "button")[0])
                for _ in range(3):
                    raton(punto)
                    self.hasta(lambda: se_ve(titulo), f"el clic no abre «{titulo}»")
                    nombre = datos[clase][0]["name"]
                    self.assertTrue(any(nombre in t for t in w.textos()), f"no se lista {nombre}: {w.textos()}")
                    self.assertTrue(any("Otros" in t for t in w.textos()), "no se cuentan los demás paquetes")
                    raton(punto)
                    self.hasta(lambda: not se_ve(titulo), f"el segundo clic no cierra «{titulo}»")
        raton(centro(nodos(VIGILADO, "button")[0]))
        w.pulsar("Actualizar")
        self.hasta(e.ventanas, f"«Actualizar» no abre una terminal. {rompe(fichero, 'utilidades/abrirTerminal.ts')}", 15)
        e.vaciar()
        apartar()
        escribir("updates.json", {**datos, "kernel": [], "gpu": [], "watched": []})
        self.hasta(lambda: not any(se_ve(g) for g in (KERNEL, GPU, VIGILADO)), "sin pendientes siguen los iconos")

    def test_usb(self):
        """El menú con tus discos de verdad; con discos simulados, en el contrato de dispositivos."""
        exigir_servicios(self)
        if not discos_usb():
            self.assertFalse(se_ve(USB), "icono de USB sin ningún disco USB")
            return
        fichero = "modulos/barra/indicadores/sistema/Usb.tsx"
        punto = centro(nodos(USB, "button")[0])
        antes = len(w.textos())
        for _ in range(3):
            raton(punto)
            self.hasta(lambda: len(w.textos()) > antes, f"el menú USB no se abre. {rompe(fichero)}")
            raton(punto)
            self.hasta(lambda: len(w.textos()) <= antes, "el menú USB no se cierra")


class Indicadores(Caso):
    def test_volumen_rueda_y_silencio(self):
        original = volumen()
        self.addCleanup(lambda: (orden("wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", str(original[0])),
                                 orden("wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", str(int(original[1])))))
        fichero = "servicios/multimedia/estadoIndicadorVolumen.ts"
        punto = centro(icono_de_volumen())
        e.entrada.mover(*punto)
        time.sleep(0.5)
        for _ in range(22):
            e.pulsar("mouse_down")
        self.hasta(lambda: volumen()[0] == 0, f"la rueda no baja el volumen hasta 0: {volumen()}. {rompe(fichero)}")
        for _ in range(22):
            e.pulsar("mouse_up")
        self.hasta(lambda: volumen()[0] == 1, f"la rueda no sube hasta 100 %, o se pasa: {volumen()}")
        for esperado in (True, False):
            raton(punto, "mouse:273")
            self.hasta(lambda: volumen()[1] == esperado, f"clic derecho no alterna el silencio. {rompe(fichero)}")
            self.hasta(lambda: (icono_de_volumen().get_name() == VOLUMEN[3]) == esperado, "el icono no lo refleja")
        # El icono sigue a los cambios hechos desde fuera, por tramos (`datosVolumen.ts`).
        for nivel, glifo in (("0.1", VOLUMEN[2]), ("0.4", VOLUMEN[1]), ("0.8", VOLUMEN[0]), ("0", VOLUMEN[3])):
            orden("wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", nivel)
            self.hasta(lambda: icono_de_volumen().get_name() == glifo,
                       f"con el volumen a {nivel} el icono no cambia. {rompe('servicios/multimedia/datosVolumen.ts')}")
        self.assertEqual(capas(), BARRA)

    def test_volumen_clic_izquierdo_abre_ajustes_rapidos(self):
        original = volumen()[1]
        raton(centro(icono_de_volumen()))
        self.hasta(lambda: capa("quick-settings"),
                   f"el clic en el icono de volumen no abre Ajustes rápidos. {rompe('modulos/barra/Barra.tsx')}")
        self.assertEqual(volumen()[1], original, "además silencia")
        orden("ags", "request", "toggle-quicksettings")
        self.hasta(lambda: not capa("quick-settings"), "Ajustes rápidos no se cierra")

    def test_teclado_virtual(self):
        self.instalado("squeekboard", "modulos/barra/controles/BotonTecladoVirtual.tsx")
        dispositivos = cfg / "devices.json"

        def encendido():
            return dispositivos.is_file() and json.loads(dispositivos.read_text() or "{}").get("tecladoVirtual", False)

        titulo = json.loads(leer("ags/textos/ajustes/dispositivos.json"))

        def alternar():
            e.pulsar(ajustes.ATAJO)
            self.hasta(ajustes.abierto, "Ajustes no se abre")
            panel.alternar("keyboard", buscar_titulo(titulo, "tecladoVirtual"))
            e.pulsar(ajustes.ATAJO)
            self.hasta(lambda: not ajustes.abierto(), "Ajustes no se cierra")

        original = encendido()
        if original:
            alternar()
        self.assertFalse(se_ve(TECLADO), "apagado en Ajustes y el botón sigue")
        alternar()
        try:
            self.hasta(lambda: se_ve(TECLADO), "encendido en Ajustes y no hay botón. "
                       + rompe("modulos/barra/Barra.tsx"))
            # Lo arranca systemd, que la jaula no tiene: se arranca el de verdad a mano.
            self.lanzar("squeekboard")
            time.sleep(2.5)
            punto = centro(nodos(TECLADO, "button")[0])
            for _ in range(3):
                raton(punto)
                self.hasta(lambda: capa("osk"), "el botón no saca el teclado. "
                           + rompe("servicios/dispositivos/tecladoVirtual.ts"))
                raton(punto)
                self.hasta(lambda: not capa("osk"), "el botón no esconde el teclado")
        finally:
            if encendido() != original:
                alternar()

    def test_grabar_la_pantalla_de_verdad(self):
        for programa in ("wf-recorder", "jq", "pw-dump"):
            self.instalado(programa, "modulos/barra/indicadores/sistema/CapturaPantalla.tsx")
        self.addCleanup(lambda: (cfg / "screencast.json").unlink(missing_ok=True))
        self.lanzar("bash", str(RAIZ / "hypr/scripts/screencast-monitor.sh"))
        for _ in range(2):
            video = Path("/tmp/grabacion.mp4")
            grabadora = self.lanzar("wf-recorder", "-y", "-f", str(video))
            self.hasta(lambda: se_ve(CAPTURA), "se graba la pantalla y no hay aviso. "
                       + rompe("modulos/barra/indicadores/sistema/CapturaPantalla.tsx",
                               "servicios/pantalla/captura.ts"), 20)
            grabadora.send_signal(signal.SIGINT)
            self.hasta(lambda: not se_ve(CAPTURA), "ya no se graba y el aviso sigue", 20)
            grabadora.wait(10)

    def test_camara_y_gestos(self):
        # Sin cámara: se escribe lo que escriben `camara-monitor.sh` y el detector de gestos.
        self.con_fichero("camara-uso.json", {"enUso": True, "desde": int(time.time()), "camaras": [
            {"nodo": "/dev/video0", "nombre": "Cámara de ejemplo", "apps": ["ejemplo"]}]})
        self.hasta(lambda: se_ve(CAMARA), "cámara en uso sin aviso. " + rompe("servicios/camara/uso.ts"))
        self.con_fichero("gestos-estado.json", {"activo": True, "estado": "neutro", "desde": int(time.time())})
        self.hasta(lambda: se_ve(GESTOS), "modo gestos sin aviso. " + rompe("servicios/gestos/estado.ts"))
        escribir("camara-uso.json", {"enUso": False, "desde": None, "camaras": []})
        escribir("gestos-estado.json", {"activo": False, "estado": "apagado"})
        self.hasta(lambda: not se_ve(CAMARA) and not se_ve(GESTOS), "apagados y los avisos siguen")

    def test_modos_ahorro_y_gaming(self):
        self.instalado("gamemoded", "servicios/energia/gamemode.ts")
        energia = e.casa / ".config/power-save/config.json"
        original = energia.read_text() if energia.is_file() else None
        self.addCleanup(lambda: energia.write_text(original) if original else energia.unlink(missing_ok=True))
        fichero = "modulos/barra/componentes/IndicadorModo.tsx"
        for _ in range(2):
            accion(capsula())
            self.hasta(lambda: capa("quick-settings"), "no se abren los ajustes rápidos")
            Widgets(AHORRO, e).pulsar(AHORRO)
            accion(capsula())
            self.hasta(lambda: se_ve(AHORRO) and not capa("quick-settings"), "activar el ahorro no lo indica. "
                       + rompe(fichero))
            apartar()
            raton(centro(nodos(AHORRO)[0]), "mouse:273")
            self.hasta(lambda: not se_ve(AHORRO), "clic derecho no desactiva el ahorro. " + rompe(fichero))
        for _ in range(2):
            accion(capsula())
            self.hasta(lambda: capa("quick-settings"), "no se abren los ajustes rápidos")
            Widgets(AHORRO, e).pulsar(JUEGO)
            accion(capsula())
            self.hasta(lambda: nodos(JUEGO, "label"), "el modo gaming no se indica. " + rompe(fichero))
            apartar()
            raton(centro(nodos(JUEGO, "label")[0]), "mouse:273")
            self.hasta(lambda: not nodos(JUEGO, "label"), "clic derecho no desactiva el modo gaming", 15)


def buscar_titulo(textos, clave):
    """El «titulo» del apartado `clave`, esté donde esté en el JSON de textos."""
    if isinstance(textos, dict):
        if isinstance(textos.get(clave), dict) and "titulo" in textos[clave]:
            return textos[clave]["titulo"]
        for valor in textos.values():
            hallado = buscar_titulo(valor, clave)
            if hallado:
                return hallado


class Interruptores(Caso):
    """Cada interruptor de Ajustes quita y vuelve a montar su indicador, con la barra en marcha."""

    def abrir_ajustes(self):
        e.pulsar(ajustes.ATAJO)
        self.hasta(ajustes.abierto, "Ajustes no se abre")

    def conmutar(self, clave, apartado, seccion="diseno", fichero="personalizacion", visto=None, al_encender=None):
        """Enciende, apaga y enciende. `visto(encendido)` dice si la barra lo refleja."""
        textos = json.loads(leer(f"ags/textos/ajustes/{fichero}.json"))
        titulo = textos["avisos"]["titulo"] if apartado == "avisos" else textos["barra"][apartado]["titulo"]
        original = preferencia(clave)
        self.abrir_ajustes()
        try:
            if not original:
                panel.alternar(seccion, titulo)
                al_encender and al_encender()
            for encendido in (True, False, True):
                if preferencia(clave) != encendido:
                    panel.alternar(seccion, titulo)
                    self.hasta(lambda: preferencia(clave) == encendido, f"«{titulo}» no se guarda")
                    encendido and al_encender and al_encender()
                if visto:
                    self.hasta(lambda: visto(encendido), lambda: f"«{titulo}» "
                               f"{'encendido' if encendido else 'apagado'} y la barra no cambia: {w.textos()}. "
                               + rompe("modulos/barra/Barra.tsx"), 10)
        finally:
            if preferencia(clave) != original:
                panel.alternar(seccion, titulo)
                self.hasta(lambda: preferencia(clave) == original, f"«{titulo}» no vuelve a como estaba")

    def ancho(self):
        return capsula().get_extents(w.Atspi.CoordType.WINDOW).width

    def por_ancho(self, clave, apartado, presente):
        """Para lo que no tiene texto: la cápsula se estrecha al quitarlo, solo si el equipo lo tiene."""
        medidas = {}

        def visto(encendido):
            time.sleep(0.8)
            medidas[encendido] = self.ancho()
            if encendido or True not in medidas:
                return True
            return (medidas[True] > medidas[False]) if presente else (medidas[True] == medidas[False])

        self.conmutar(clave, apartado, visto=visto)

    def test_bateria_del_equipo(self):
        # Con tu batería, o sin ella; la simulada, en el contrato de dispositivos.
        exigir_servicios(self)
        self.por_ancho("batteryBar", "bateria", hay_bateria())

    def test_red(self):
        exigir_servicios(self)
        red = red_conectada()
        if red == "cable":
            self.conmutar("networkBar", "red", visto=lambda si: se_ve(CABLE) == si)
        else:
            self.por_ancho("networkBar", "red", red is not None)

    def test_compartir_pantalla(self):
        self.instalado("wf-recorder", "modulos/barra/indicadores/sistema/CapturaPantalla.tsx")
        guion = "screencast-monitor.sh"
        self.addCleanup(lambda: (cfg / "screencast.json").unlink(missing_ok=True))
        self.addCleanup(detener, guion)
        self.lanzar("wf-recorder", "-y", "-f", "/tmp/grabacion.mp4")
        if preferencia("screencastIndicator"):
            self.lanzar("bash", str(RAIZ / "hypr/scripts" / guion))
        # Apagado no basta con esconder el aviso: su monitor y lo que cuelga de él tienen que parar.
        self.conmutar("screencastIndicator", "compartirPantalla",
                      visto=lambda si: se_ve(CAPTURA) if si else
                      not se_ve(CAPTURA) and not procesos_con(guion) and not procesos_con("pw-mon"))

    def test_bandeja(self):
        self.app_de_bandeja()
        self.conmutar("trayBar", "bandeja", visto=lambda si: bool(en_la_bandeja()) == si)

    def test_notificaciones(self):
        self.avisar("prueba de la barra")
        self.conmutar("notificationBar", "notificaciones", visto=lambda si: bool(notificaciones()) == si)

    def test_escritorios(self):
        self.conmutar("workspacesBar", "workspaces", visto=lambda si: bool(escritorios()) == si)

    def test_actualizaciones(self):
        guion = "updates-monitor.sh"
        self.addCleanup(lambda: (cfg / "updates.json").unlink(missing_ok=True))
        self.addCleanup(detener, guion)
        poner = lambda: (time.sleep(1.5), escribir("updates.json", actualizaciones_de_ejemplo()))
        poner()
        self.conmutar("updatesMonitor", "avisos", "updates", "actualizaciones", al_encender=poner,
                      visto=lambda si: se_ve(VIGILADO) if si else not se_ve(VIGILADO) and not procesos_con(guion))


class Bandeja(Caso):
    def test_una_app_real_su_menu_y_su_salida(self):
        app = self.app_de_bandeja()
        fichero = "modulos/barra/bandeja/BotonElementoBandeja.tsx"
        punto = centro(en_la_bandeja()[0])
        antes = len(w.textos())
        for _ in range(3):
            raton(punto)
            self.hasta(lambda: len(w.textos()) >= antes + 3, f"el menú de la app no se abre. {rompe(fichero)}")
            raton(punto)
            self.hasta(lambda: len(w.textos()) <= antes, "el menú de la app no se cierra")
        raton(punto)
        self.matar(app)  # con el menú abierto
        self.hasta(lambda: not en_la_bandeja(), "la app se ha cerrado y su icono sigue", 15)
        self.assertFalse(se_ve(DESBORDAR))

    def test_muchas_apps_se_agrupan(self):
        codigo = ("import gi; gi.require_version('AyatanaAppIndicator3', '0.1'); gi.require_version('Gtk', '3.0')\n"
                  "from gi.repository import AyatanaAppIndicator3 as A, Gtk\n"
                  "i = A.Indicator.new('ejemplo', 'utilities-terminal', A.IndicatorCategory.APPLICATION_STATUS)\n"
                  "m = Gtk.Menu(); o = Gtk.MenuItem(label='Ejemplo'); m.append(o); m.show_all(); i.set_menu(m)\n"
                  "i.set_status(A.IndicatorStatus.ACTIVE); Gtk.main()\n")
        self.assertEqual(subprocess.run(["python3", "-c", codigo.split("\ni = ")[0]], capture_output=True).returncode, 0,
                         "falta libayatana-appindicator, que instala install.sh")
        self.app_de_bandeja()
        segunda = self.lanzar("python3", "-c", codigo)
        chevron = lambda: nodos(DESBORDAR)
        self.hasta(chevron, "con dos apps y el límite en 2 no se agrupan. "
                   + rompe("modulos/barra/bandeja/DesbordamientoBandeja.tsx"), 20)
        punto = centro(chevron()[0])
        for _ in range(3):
            raton(punto)
            # El propio botón de agrupar es un botón de menú más.
            self.hasta(lambda: len(en_la_bandeja()) >= 3, "la rejilla no enseña las apps")
            raton(punto)
            self.hasta(lambda: len(en_la_bandeja()) == 1, "la rejilla no se cierra")
        self.matar(segunda)
        self.hasta(lambda: not chevron() and len(en_la_bandeja()) == 1, "con una sola app sigue agrupado", 15)


class Escritorios(Caso):
    FICHEROS = ("modulos/barra/escritorios/BotonEscritorio.tsx", "servicios/ventanas/acciones.ts")

    def ir(self, ident):
        e.evaluar(f"hl.dispatch(hl.dsp.focus({{ workspace = {ident} }}))")
        self.hasta(lambda: e.escritorio() == ident, f"no se llega al escritorio {ident}")

    def numero(self, ident):
        return centro(nodos(str(ident), "button")[0])

    def dos_escritorios(self):
        e.abrir_ventana("uno")
        self.ir(2)
        e.abrir_ventana("dos")
        self.hasta(lambda: {"1", "2"} <= set(escritorios()), f"faltan pastillas: {escritorios()}")

    def test_pulsar_un_escritorio_cambia_a_el(self):
        self.dos_escritorios()
        for _ in range(4):
            for ident in (1, 2):
                raton(self.numero(ident), pausa=0.3)
                self.hasta(lambda: e.escritorio() == ident, f"pulsar «{ident}» no lleva allí. {rompe(*self.FICHEROS)}")

    def test_vista_previa(self):
        self.dos_escritorios()
        vista = lambda: [o for o in procesos() if "vista-escritorio" in o]
        fichero = "modulos/barra/escritorios/gestorVistaPrevia.ts"
        punto = self.numero(1)
        for _ in range(3):
            raton(punto, "mouse:273")
            self.hasta(lambda: capa("workspace-preview") and vista(),
                       f"clic derecho no abre la vista previa. {rompe(fichero)}")
            raton(punto, "mouse:273")
            self.hasta(lambda: not capa("workspace-preview") and not vista(), "la vista previa no se cierra")
        for _ in range(9):
            raton(punto, "mouse:273", pausa=0.03)
        time.sleep(1)
        apartar()
        if capa("workspace-preview"):
            raton(punto, "mouse:273")
            apartar()
        self.hasta(lambda: not capa("workspace-preview") and not vista(),
                   f"tras pulsar muy seguido queda la vista previa o su proceso: {vista()}. {rompe(fichero)}")
        raton(punto, "mouse:273")
        self.hasta(lambda: capa("workspace-preview"), "no se abre")
        e.vaciar()  # las ventanas se cierran con la vista abierta
        apartar()

    def test_clics_en_los_iconos_de_app(self):
        e.abrir_ventana("uno")
        e.abrir_ventana("dos")
        self.hasta(lambda: len(iconos_de_app()) >= 2, f"no salen los iconos de las apps: {w.textos()}")
        punto = centro(iconos_de_app()[0])
        completa = lambda: max(v["fullscreen"] for v in e.ventanas())
        raton(punto, "mouse:274")
        self.hasta(lambda: completa() == 1, f"clic central no maximiza. {rompe(*self.FICHEROS)}")
        raton(punto, "mouse:274")
        self.hasta(lambda: completa() == 0, "clic central no deshace")
        raton(punto, "mouse:273")
        self.hasta(lambda: completa() == 2, f"clic derecho no pone a pantalla completa. {rompe(*self.FICHEROS)}")
        self.hasta(lambda: capas() == [], "con pantalla completa la barra sigue")
        e.evaluar('hl.dispatch(hl.dsp.window.fullscreen({ mode = "fullscreen" }))')
        self.hasta(barra_a_la_vista, "al salir de pantalla completa la barra no vuelve")

    def test_arrastrar_reordena(self):
        self.dos_escritorios()
        donde = lambda: {v["class"]: v["workspace"]["id"] for v in e.ventanas()}
        origen, destino = self.numero(1), self.numero(2)

        def arrastrar():
            time.sleep(0.5)
            for paso in range(1, 9):
                e.entrada.mover(origen[0] + (destino[0] - origen[0] + 20) * paso // 8, origen[1])

        e.entrada.mover(*origen)
        time.sleep(0.2)
        e.entrada.pulsar([], "mouse:272", mientras=arrastrar)
        self.hasta(lambda: donde() == {"uno": 2, "dos": 1}, lambda: f"arrastrar no intercambia: {donde()}. "
                   + rompe("modulos/barra/escritorios/Escritorios.tsx", "servicios/escritorios/operaciones.ts"))


class Juegos(Caso):
    def test_indicador_menu_y_pantalla_completa(self):
        fichero = "modulos/barra/juegos/IndicadorJuegos.tsx"
        e.abrir_ventana("uno")
        self.abrir_juego()
        boton = lambda: next(n for n in nodos(JUEGO, "button")
                             if n.get_extents(w.Atspi.CoordType.WINDOW).width > 30)
        punto = centro(boton())
        for _ in range(3):
            raton(punto, "mouse:273")
            self.hasta(lambda: any("Cerrar juego" in t for t in w.textos()), f"clic derecho sin menú. {rompe(fichero)}")
            raton(punto, "mouse:273")
            self.hasta(lambda: not any("Cerrar juego" in t for t in w.textos()), "el menú del juego no se cierra")
        e.evaluar("hl.dispatch(hl.dsp.focus({ workspace = 2 }))")
        raton(centro(boton()))
        self.hasta(lambda: e.activa().get("class") == "steam_app_1234" and e.activa().get("fullscreen") == 2,
                   lambda: f"el clic no lleva al juego a pantalla completa: {e.activa()}. {rompe(fichero)}")
        e.evaluar('hl.dispatch(hl.dsp.window.fullscreen({ mode = "fullscreen" }))')
        self.hasta(barra_a_la_vista, "la barra no vuelve")
        e.evaluar('hl.dispatch(hl.dsp.window.close({ window = "class:steam_app_1234" }))')
        self.hasta(lambda: not nodos(JUEGO, "button"), "cerrado el juego, su icono sigue", 15)

    def test_las_acciones_del_menu_actuan(self):
        fichero = "modulos/barra/juegos/IndicadorJuegos.tsx"
        e.abrir_ventana("uno")
        self.abrir_juego()
        boton = lambda: next(n for n in nodos(JUEGO, "button")
                             if n.get_extents(w.Atspi.CoordType.WINDOW).width > 30)

        def elegir(accion):
            raton(centro(boton()), "mouse:273")
            self.hasta(lambda: any(t.endswith(accion) for t in w.textos()), f"sin «{accion}» en el menú")
            w.pulsar(next(t for t in w.textos() if t.endswith(accion) and len(t) < 25), "menu item")

        e.evaluar("hl.dispatch(hl.dsp.focus({ workspace = 2 }))")
        elegir("Ir al juego")
        self.hasta(lambda: e.activa().get("class") == "steam_app_1234",
                   f"«Ir al juego» no hace nada. {rompe(fichero)}")
        elegir("Cerrar juego")
        self.hasta(lambda: not nodos(JUEGO, "button"), f"«Cerrar juego» no cierra el juego. {rompe(fichero)}")


class Autoocultado(Caso):
    def alternar_ajuste(self):
        textos = json.loads(leer("ags/textos/ajustes/personalizacion.json"))
        antes = preferencia("barAutoHide")
        e.pulsar(ajustes.ATAJO)
        self.hasta(ajustes.abierto, "Ajustes no se abre")
        panel.alternar("comportamiento", textos["barra"]["ocultacionAutomatica"]["titulo"])
        self.hasta(lambda: preferencia("barAutoHide") != antes, "el ajuste no se guarda")
        e.pulsar(ajustes.ATAJO)
        self.hasta(lambda: not ajustes.abierto(), "Ajustes no se cierra")

    def revelar(self):
        e.entrada.mover(960, 300)
        time.sleep(0.2)
        e.entrada.mover(960, 0)
        time.sleep(0.4)
        e.entrada.mover(960, 20)
        self.hasta(barra_a_la_vista, f"llevar el puntero arriba no revela la barra. {rompe('modulos/barra/Barra.tsx')}")
        time.sleep(0.6)

    def test_se_oculta_y_se_revela(self):
        self.alternar_ajuste()
        try:
            apartar()
            for _ in range(3):
                self.revelar()
                apartar()
                self.hasta(lambda: not barra_a_la_vista(), "apartado el puntero, la barra no se oculta")
            self.revelar()
            accion(capsula())
            apartar()
            self.assertTrue(capa("quick-settings") and barra_a_la_vista(), "con un panel abierto se oculta")
            orden("ags", "request", "toggle-quicksettings")
            self.hasta(lambda: not barra_a_la_vista(), "cerrado el panel no se oculta")
            for _ in range(8):
                e.entrada.mover(960, 0)
                time.sleep(0.05)
                e.entrada.mover(*CENTRO)
                time.sleep(0.05)
            apartar()
            self.hasta(lambda: not barra_a_la_vista(), "entrando y saliendo deprisa se queda fuera")
        finally:
            self.alternar_ajuste()
        self.hasta(barra_a_la_vista, "desactivado el autoocultado, la barra no vuelve")

    def test_el_atajo_la_oculta_y_la_devuelve(self):
        for _ in range(3):
            e.pulsar("SUPER+B")
            self.hasta(lambda: capas() == ZONA_DE_REVELADO, lambda: f"SUPER+B no la oculta: {capas()}")
            e.entrada.mover(960, 0)
            time.sleep(0.6)
            self.assertFalse(barra_a_la_vista(), "oculta con el atajo, el puntero la saca")
            apartar(0.2)
            e.pulsar("SUPER+B")
            self.hasta(barra_a_la_vista, "SUPER+B no la devuelve")
        for _ in range(11):
            orden("ags", "request", "toggle-bar")
        self.hasta(lambda: capas() == ZONA_DE_REVELADO, lambda: f"11 alternancias y queda {capas()}")
        orden("ags", "request", "toggle-bar")
        self.hasta(lambda: capas() == BARRA, lambda: f"12 alternancias y queda {capas()}")

    def test_pantalla_completa(self):
        e.abrir_ventana("uno")
        alternar = lambda: e.evaluar('hl.dispatch(hl.dsp.window.fullscreen({ mode = "fullscreen" }))')
        for _ in range(3):
            alternar()
            self.hasta(lambda: capas() == [], lambda: f"a pantalla completa queda {capas()}. "
                       + rompe("modulos/barra/Barra.tsx", "servicios/escritorios/pantallaCompleta.ts"))
            e.entrada.mover(960, 0)
            time.sleep(0.6)
            self.assertEqual(capas(), [], "a pantalla completa el puntero saca la barra")
            apartar(0.2)
            alternar()
            self.hasta(barra_a_la_vista, "al salir no vuelve")
        for _ in range(12):
            alternar()
        self.hasta(barra_a_la_vista, "tras alternar muy seguido no vuelve")
        raton(centro(reloj()))
        self.hasta(lambda: capa("calendar-panel"), "no se abre el calendario")
        alternar()
        self.hasta(lambda: not barra_a_la_vista(), "con el calendario abierto la barra tapa la pantalla completa")
        alternar()
        self.hasta(barra_a_la_vista, "la barra no vuelve")
        if capa("calendar-panel"):
            orden("ags", "request", "toggle-calendar")


class Limites(Caso):
    def test_muchas_ventanas_escritorios_y_titulos_larguisimos(self):
        largo = "título larguísimo " * 150  # Wayland no admite mensajes de más de 4 KB
        for ident in range(1, 13):
            e.evaluar(f"hl.dispatch(hl.dsp.focus({{ workspace = {ident} }}))")
            self.ventana(f"v{ident}", largo)
            self.hasta(lambda: any(v["class"] == f"v{ident}" for v in e.ventanas()), "no abre", 20)
        for n in range(10):
            self.ventana(f"m{n}", largo)
        self.hasta(lambda: len(e.ventanas()) == 22, f"solo hay {len(e.ventanas())} ventanas", 30)
        time.sleep(2)
        preferencias = json.loads((cfg / "preferences.json").read_text())
        if preferencia("workspacesBar"):
            limite = preferencias.get("workspaceVisibleLimit", 9)
            self.assertLessEqual(len(escritorios()), max(limite, 1) + 1, f"demasiadas pastillas: {escritorios()}")
            iconos = iconos_de_app()
            tope = preferencias.get("workspaceAppLimit", 4)
            self.assertLessEqual(len(iconos), len(escritorios()) * tope, "más iconos que el tope por escritorio")
            e.entrada.mover(*centro(iconos[-1]))
            time.sleep(1.5)
        for notificacion in range(30):
            self.avisar(largo if notificacion % 2 else f"aviso {notificacion}", largo)
        self.assertEqual(capas(), BARRA, "la barra ha cambiado de tamaño")
        self.assertEqual(shell.poll(), None, "el shell se ha caído")
        for nombre, hallado in (("reloj", reloj), ("cápsula", capsula),
                                ("energía", lambda: nodos(ENERGIA, "button"))):
            boton = hallado()
            boton = boton[0] if isinstance(boton, list) else boton
            self.assertTrue(boton and centro(boton)[0] < 1920, f"«{nombre}» se sale de la pantalla")
        e.vaciar()
        self.hasta(lambda: escritorios() in ([], ["1"]), lambda: f"quedan pastillas: {escritorios()}", 15)

    def test_ventanas_que_nacen_y_mueren_sin_parar(self):
        for _ in range(3):
            ventanas = [self.ventana(f"r{n}") for n in range(5)]
            time.sleep(0.4)
            for v in ventanas:
                self.matar(v)
        self.hasta(lambda: not e.ventanas(), "quedan ventanas")
        time.sleep(1)
        self.assertEqual(shell.poll(), None, "el shell se ha caído")

    def test_estados_que_cambian_a_medio_escribir(self):
        self.addCleanup(lambda: (cfg / "updates.json").unlink(missing_ok=True))
        entero = json.dumps(actualizaciones_de_ejemplo())
        self.esperados = ["SyntaxError", "[actualizaciones]", "updates"]
        for n in range(40):
            escribir("updates.json", entero[: (n * 37) % len(entero)] if n % 2 else entero)
            time.sleep(0.05)
        for roto in ("", "{", "null", "[]", "7", '{"kernel": 7, "gpu": "x", "watched": [null]}'):
            escribir("updates.json", roto)
            time.sleep(0.5)
        escribir("updates.json", entero)
        self.hasta(lambda: se_ve(VIGILADO), "tras un fichero roto ya no se leen las actualizaciones")
        (cfg / "updates.json").unlink()
        self.hasta(lambda: not se_ve(VIGILADO), "borrado el fichero, el aviso sigue")


class Reinicios(Caso):
    """Para y vuelve a arrancar el shell. `ajustes.ROTURAS`: con ficheros rotos sí puede quejarse."""

    errores_que_cuentan = ajustes.ROTURAS

    def setUp(self):
        super().setUp()
        self.copia = Path("/tmp/copia-barra")
        configuracion = e.casa / ".config"
        shutil.rmtree(self.copia, ignore_errors=True)
        for nombre in ("gigishell", "power-save"):
            if (configuracion / nombre).is_dir():
                shutil.copytree(configuracion / nombre, self.copia / nombre, symlinks=True)
        self.addCleanup(self.restaurar)

    def restaurar(self):
        parar_shell()
        configuracion = e.casa / ".config"
        for nombre in ("gigishell", "power-save"):
            shutil.rmtree(configuracion / nombre, ignore_errors=True)
            if (self.copia / nombre).is_dir():
                shutil.copytree(self.copia / nombre, configuracion / nombre, symlinks=True)
        arrancar_shell()
        self.antes, self.marca = procesos(), len(e.registro("ags"))

    def reiniciar(self, preparar=None):
        parar_shell()
        if preparar:
            preparar()
        arrancar_shell()
        errores = [x for x in e.registro("ags").splitlines() if ajustes.ROTURAS.search(x)]
        self.assertEqual(errores, [], "errores al arrancar")

    def barra_entera(self):
        self.hasta(lambda: reloj() and capsula() and nodos(ARCH, "button") and nodos(ENERGIA, "button"),
                   lambda: f"la barra arranca a medias: {w.textos()}")

    def test_parar_no_deja_nada_y_arrancar_repetido_tampoco(self):
        vivos = None
        for vuelta in range(4):
            parar_shell()
            sobran = lambda: procesos() - SIN_SHELL
            self.assertTrue(esperar(lambda: not sobran(), 25),
                            f"con el shell parado siguen en marcha: {dict(sobran())}")
            self.assertEqual(capas(), [], "con el shell parado quedan superficies")
            arrancar_shell()
            self.barra_entera()
            self.assertEqual(capas(), BARRA, f"arranque {vuelta + 2}: no hay una sola barra")
            if vivos is not None:
                crecen = lambda: procesos() - vivos
                self.assertTrue(esperar(lambda: not crecen(), 25), f"se acumulan procesos: {dict(crecen())}")
            vivos = vivos or procesos()

    def test_json_estropeados(self):
        ficheros = [e.casa / ".config" / n for n in ajustes.ficheros_de_ajustes()]
        self.assertGreater(len(ficheros), 10, "no se han hallado los JSON que usa el shell")
        for contenido in ("{roto", "null", "[]", '{"version": "x", "alarmas": 7}', ""):
            with self.subTest(contenido=contenido):
                def estropear():
                    for f in ficheros:
                        f.parent.mkdir(parents=True, exist_ok=True)
                        f.write_text(contenido)
                self.reiniciar(estropear)
                # Sin preferencias legibles vuelve el autoocultado de fábrica.
                e.entrada.mover(960, 0)
                time.sleep(0.6)
                e.entrada.mover(960, 20)
                self.hasta(barra_a_la_vista, "con los ficheros rotos no hay barra")
                self.barra_entera()
                apartar(0.2)

    def test_sin_ningun_fichero_de_ajustes(self):
        def vaciar():
            for nombre in ("gigishell", "power-save"):
                shutil.rmtree(e.casa / ".config" / nombre, ignore_errors=True)

        self.reiniciar(vaciar)
        self.hasta(lambda: not barra_a_la_vista(), "de fábrica la barra se oculta sola y no lo hace", 10)
        e.entrada.mover(960, 0)
        time.sleep(0.6)
        e.entrada.mover(960, 20)
        self.hasta(barra_a_la_vista, "de fábrica no se revela")
        self.barra_entera()

    def test_una_alarma_cercana_se_anuncia_en_el_reloj(self):
        def poner():
            hora = time.strftime("%H:%M", time.localtime(time.time() + 30 * 60))
            escribir("reloj.json", {"version": 1, "alarmas": [
                {"id": "ejemplo", "etiqueta": "Ejemplo", "hora": hora, "activa": True, "tipo": "semanal",
                 "dias": [0, 1, 2, 3, 4, 5, 6, 7]}]})

        self.reiniciar(poner)
        self.hasta(lambda: se_ve(ALARMA), "alarma dentro de media hora y el reloj no lo dice. "
                   + rompe("modulos/barra/indicadores/tiempo/IndicadorAlarma.tsx"))


if __name__ == "__main__":
    ejecutar_en_jaula(__file__, ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags", "awww",
                                 "xdg-dbus-proxy", "busctl", "nmcli", "lsblk", "wpctl", "pkill", "notify-send",
                                 "fc-list", "python3"), bus_real=True, exigir=True, requiere_atspi=True)
    probar_grupos(("Bandeja", "Indicadores", "Escritorios", "Reinicios"))
