"""Un escritorio de usar y tirar: el Hyprland instalado, con la config del repo y TUS ajustes
copiados, sin pantalla y encerrado con bwrap. No es un test.

Dentro no hay red, ni D-Bus de la sesión, ni sus procesos (espacio de PIDs propio: un `pkill` de un
atajo no alcanza nada de fuera), ni tu carpeta personal, ni acceso a la pantalla: de la GPU solo el
nodo de render. Lo único que no corre es el arranque automático. Las órdenes que tocarían el equipo
(volumen, brillo, energía) se sustituyen por un registro.

Con `bus_real=True` ve además los servicios del sistema de verdad (red, batería, discos, Bluetooth)
a través de `xdg-dbus-proxy`, que solo deja LEER: cualquier escritura se deniega."""

import json
import errno
import os
import select
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

from comun import RAIZ

NODO = "/dev/dri/renderD128"
PATH_JAULA = "/usr/local/bin:/usr/bin"
APUNTADAS = ("brightnessctl", "ddcutil", "playerctl", "systemctl", "loginctl", "hyprlock",
             "qalculate-gtk", "shutdown", "poweroff")


SERVICIOS = ("org.freedesktop.NetworkManager", "org.freedesktop.UPower", "org.freedesktop.UDisks2", "org.bluez")
LECTURAS = ("org.freedesktop.DBus.Properties.Get", "org.freedesktop.DBus.Properties.GetAll",
            "org.freedesktop.DBus.ObjectManager.GetManagedObjects", "org.freedesktop.DBus.Introspectable.Introspect")
LECTURAS_PROPIAS = {
    "org.freedesktop.UPower": ("EnumerateDevices", "GetDisplayDevice", "GetCriticalAction"),
    "org.freedesktop.NetworkManager": ("GetDevices", "GetAllDevices", "GetPermissions",
                                       "Settings.ListConnections", "Settings.Connection.GetSettings"),
}


def _nodo_render():
    """Devuelve un nodo accesible y si hubo nodos denegados, sin inicializar la GPU."""
    denegado = False
    for nodo in sorted(Path("/dev/dri").glob("renderD*")):
        if not nodo.is_char_device():
            continue
        try:
            fd = os.open(nodo, os.O_RDWR | os.O_CLOEXEC)
        except OSError as error:
            if error.errno not in (errno.EACCES, errno.EPERM):
                raise
            denegado = True
            continue
        os.close(fd)
        return str(nodo), denegado
    return None, denegado


def _atspi_disponible():
    """Prueba PyGObject y el typelib de Atspi con el entorno limpio que verá la jaula."""
    codigo = """\
try:
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
except (ImportError, ValueError):
    raise SystemExit(3)
"""
    try:
        r = subprocess.run([sys.executable, "-c", codigo], env={"PATH": PATH_JAULA},
                           capture_output=True, text=True, timeout=5)
    except subprocess.TimeoutExpired:
        raise RuntimeError("la comprobación de PyGObject/Atspi no terminó en 5 s") from None
    if r.returncode not in (0, 3):
        raise RuntimeError(f"falló la comprobación de PyGObject/Atspi: {r.stderr.strip()}")
    return r.returncode == 0


def _bus_de_solo_lectura(carpeta):
    """El proxy del bus del sistema escuchando en `carpeta/bus`, o None si aquí no se puede.
    Vive mientras viva este proceso: se cierra solo al cerrarse el descriptor que se le pasa.
    Espera como máximo cinco segundos a que el proxy confirme que está listo."""
    real = "/run/dbus/system_bus_socket"
    proxy = shutil.which("xdg-dbus-proxy", path=PATH_JAULA)
    if not proxy or not os.path.exists(real):
        return None
    orden = [proxy, f"unix:path={real}", str(carpeta / "bus"), "--filter"]
    for servicio in SERVICIOS:
        orden += [f"--see={servicio}", f"--broadcast={servicio}=*@/*"]
        propias = [f"{servicio}.{m}" for m in LECTURAS_PROPIAS.get(servicio, ())]
        orden += [f"--call={servicio}={m}@/*" for m in (*LECTURAS, *propias)]
    lee, escribe = os.pipe()
    try:
        proceso = subprocess.Popen([orden[0], f"--fd={escribe}", *orden[1:]], pass_fds=(escribe,))
    except OSError:
        os.close(lee)
        return None
    finally:
        os.close(escribe)
    if select.select([lee], [], [], 5)[0] and os.read(lee, 1):
        return lee
    os.close(lee)
    if proceso.poll() is None:
        proceso.terminate()
        try:
            proceso.wait(timeout=1)
        except subprocess.TimeoutExpired:
            proceso.kill()
            proceso.wait()
    return None


def ejecutar_en_jaula(fichero, programas=("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session"),
                      bus_real=False, exigir=False, opciones=(), envoltorio=(), requisitos=(), requiere_atspi=False):
    """En el proceso de fuera: relanza `fichero` dentro de la jaula y sale con su resultado. Con `exigir`,
    que falte algo es un fallo y no un salto; `opciones` son de bwrap, `envoltorio` va delante de Python y
    `requisitos` añade condiciones del test como pares (descripción, disponible). `requiere_atspi` verifica
    PyGObject y el typelib que usan los tests de accesibilidad antes de arrancar Hyprland."""
    if os.environ.get("GIGI_JAULA"):
        return
    nodo, sin_permiso = _nodo_render()
    faltan = [] if shutil.which("bwrap") else ["bwrap"]
    faltan.extend(p for p in ("dbus-daemon", *programas) if not shutil.which(p, path=PATH_JAULA))
    if not nodo:
        faltan.append("permiso para abrir un nodo de render DRM" if sin_permiso else
                      "un nodo de render DRM (/dev/dri/renderD*)")
    faltan.extend(nombre for nombre, disponible in requisitos if not disponible)
    if requiere_atspi and not _atspi_disponible():
        faltan.append("PyGObject/Atspi-2.0")
    if bus_real and not os.path.exists("/run/dbus/system_bus_socket"):
        faltan.append("/run/dbus/system_bus_socket")
    if faltan:
        print(f"{'FALTA' if exigir else 'SALTADO: falta'} {', '.join(faltan)}")
        sys.exit(int(exigir))
    casa_real = Path.home()
    with tempfile.TemporaryDirectory(prefix="gigi-jaula-") as tmp:
        casa = Path(tmp, "casa")
        config = casa / ".config"
        config.mkdir(parents=True)
        if (casa_real / ".config/gigishell").is_dir():
            shutil.copytree(casa_real / ".config/gigishell", config / "gigishell", symlinks=True,
                            ignore=shutil.ignore_patterns("*creds*", "copias-de-seguridad"))
        # Como en una instalación real: el repo en ~/GiGiShell y sus carpetas enlazadas desde ~/.config.
        repo = casa_real / "GiGiShell"
        for parte in ("ags", "hypr"):
            (config / parte).symlink_to(repo / parte)
        sin_arranque = Path(tmp, "autostart.lua")
        sin_arranque.write_text("-- sin arranque automático en la jaula\n")
        binarios = casa_real / ".local/bin"  # los instalados, si los hay: transiciones, miniaturas, brillo
        montajes = ["--ro-bind", str(RAIZ), str(repo)] if repo != RAIZ else []
        # GUdev enumera cámaras desde sysfs aunque /dev no tenga sus nodos.
        if Path("/sys/class/video4linux").is_dir():
            montajes += ["--tmpfs", "/sys/class/video4linux"]
        tlp = "/etc/gigishell/tlp"
        if Path(tlp).is_dir():
            tlp_falso = Path(tmp, "tlp")
            tlp_falso.mkdir()
            montajes += ["--bind", str(tlp_falso), tlp]
        if binarios.is_dir():
            (casa / ".local/bin").mkdir(parents=True)
            montajes += ["--ro-bind", str(binarios), str(binarios)]
        fd_bus = None
        if bus_real:
            proxy = Path(tmp, "bus")
            proxy.mkdir()
            fd_bus = _bus_de_solo_lectura(proxy)
            if fd_bus is None:
                print(f"{'FALTA' if exigir else 'SALTADO: falta'} xdg-dbus-proxy no quedó listo en 5 s")
                sys.exit(int(exigir))
            montajes += ["--ro-bind", str(proxy), "/run/bus-real",
                         "--setenv", "GIGI_BUS_SISTEMA", "unix:path=/run/bus-real/bus"]
        orden = ["bwrap", "--unshare-all", "--die-with-parent", "--ro-bind", "/", "/", "--dev", "/dev",
                 "--dev-bind", nodo, NODO, "--proc", "/proc", "--ro-bind", "/sys", "/sys",
                 "--tmpfs", "/run", "--tmpfs", "/tmp", "--tmpfs", "/home",
                 "--bind", str(casa), str(casa_real), "--ro-bind", str(RAIZ), str(RAIZ),
                 "--clearenv", *montajes, "--ro-bind", str(sin_arranque), str(repo / "hypr/gigishell/autostart.lua"),
                 "--setenv", "GIGI_JAULA", "1", "--setenv", "HOME", str(casa_real),
                 "--setenv", "PATH", PATH_JAULA, "--setenv", "LANG", "es_ES.UTF-8",
                 "--setenv", "XDG_RUNTIME_DIR", "/run/u", *opciones,
                 "dbus-run-session", "--", *envoltorio, sys.executable, "-B", str(Path(fichero).resolve()), *sys.argv[1:]]
        try:
            codigo = subprocess.run(orden, stdin=subprocess.DEVNULL).returncode
        finally:
            if fd_bus is not None:
                os.close(fd_bus)
        sys.exit(codigo)


def probar_grupos(*grupos):
    """Los grupos eligen clases o casos por nombre; el último reúne los casos restantes."""
    opciones = [f"--grupo-{numero}" for numero in range(1, len(grupos) + 2)]
    if len(sys.argv) != 2 or sys.argv[1] not in opciones:
        unittest.main(verbosity=2)
        return
    indice = opciones.index(sys.argv[1])

    def pertenece(caso):
        nombre = caso.id().split(".", 1)[1]
        for numero, grupo in enumerate(grupos):
            if any(nombre == prefijo or nombre.startswith(prefijo + ".") for prefijo in grupo):
                return numero == indice
        return indice == len(grupos)

    pruebas = unittest.defaultTestLoader.loadTestsFromModule(sys.modules["__main__"])
    seleccion = unittest.TestSuite(
        unittest.TestSuite(caso for caso in grupo if pertenece(caso)) for grupo in pruebas
    )
    resultado = unittest.TextTestRunner(verbosity=2).run(seleccion)
    sys.exit(0 if resultado.wasSuccessful() and resultado.testsRun else 1)


def esperar(condicion, limite=10.0, paso=0.1):
    """El primer valor verdadero de `condicion()`, o el último si se acaba el tiempo."""
    fin = time.monotonic() + limite
    while True:
        valor = condicion()
        if valor or time.monotonic() > fin:
            return valor
        time.sleep(paso)


class Escritorio:
    def __init__(self):
        # Fuera de la jaula, esto escribiría en tu sesión y `vaciar` mataría tus programas.
        if not os.environ.get("GIGI_JAULA"):
            raise unittest.SkipTest("solo dentro de la jaula: ejecuta el fichero del test")
        from _entrada import Entrada
        runtime = Path(os.environ["XDG_RUNTIME_DIR"])
        runtime.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.casa = Path.home()
        self.apuntes = Path("/tmp/ordenes.log")
        falsos = Path("/tmp/falsos")
        falsos.mkdir()
        for nombre in APUNTADAS:
            (falsos / nombre).write_text(f'#!/bin/sh\necho "{nombre} $*" >> {self.apuntes}\n')
            (falsos / nombre).chmod(0o755)
        # Reproduce las anotaciones que lee el shell, sin usar sudo ni TLP reales.
        (falsos / "sudo").write_text("""#!/bin/sh
[ "$#" -eq 3 ] && [ "$1" = -n ] && [ "$2" = /usr/local/bin/gigishell-tlp-apply ] || exit 1
case "$3" in
    ac|sav) printf '%s\\n' "$3" > /run/gigishell-tlp-perfil ;;
    auto) rm -f /run/gigishell-tlp-perfil ;;
    normal|ahorro)
        printf '%s\\n' "$3" > /etc/gigishell/tlp/active &&
            rm -f /run/gigishell-tlp-perfil ;;
    *) exit 1 ;;
esac
""")
        (falsos / "sudo").chmod(0o755)
        if shutil.which("ags"):  # `ags` sí se ejecuta: solo se anota lo que se le pide
            (falsos / "ags").write_text(f'#!/bin/sh\necho "ags $*" >> {self.apuntes}\nexec {shutil.which("ags")} "$@"\n')
            (falsos / "ags").chmod(0o755)
        os.environ["PATH"] = f"{falsos}:{os.environ['PATH']}"
        self.procesos = []
        aqui = Path(__file__).parent
        self.bus_real = bool(os.environ.get("GIGI_BUS_SISTEMA"))
        if self.bus_real:
            os.environ["DBUS_SYSTEM_BUS_ADDRESS"] = os.environ["GIGI_BUS_SISTEMA"]
        else:
            # Un bus del sistema propio y vacío: como si NetworkManager, BlueZ, UPower… estuvieran parados.
            bus = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address"],
                                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            self.procesos.append(bus)
            os.environ["DBUS_SYSTEM_BUS_ADDRESS"] = bus.stdout.readline().strip()
        # Audio propio y sin tarjeta: el volumen y el micrófono se prueban de verdad.
        for servidor in ("pipewire", "wireplumber", "pipewire-pulse"):
            if shutil.which(servidor):
                self._lanzar([servidor], servidor)
        self._montar_audio()
        self._lanzar([sys.executable, "-B", str(aqui / "_pantalla_falsa.py"), str(runtime / "padre"), NODO],
                     "padre")
        if not esperar((runtime / "padre").exists):
            raise unittest.SkipTest("no arranca la pantalla falsa")
        self._lanzar(["Hyprland", "-c", str(self.casa / ".config/hypr/hyprland.lua")], "hyprland",
                     {"WAYLAND_DISPLAY": "padre", "HYPRLAND_NO_CRASHREPORTER": "1", "HYPRLAND_NO_SD_NOTIFY": "1"})
        firmas = runtime / "hypr"
        listo = esperar(lambda: firmas.is_dir() and any((d / ".socket.sock").exists() for d in firmas.iterdir()), 30)
        if not listo:
            raise AssertionError("Hyprland no arranca en la jaula:\n" + self.registro("hyprland")[-3000:])
        os.environ["HYPRLAND_INSTANCE_SIGNATURE"] = next(firmas.iterdir()).name
        display = esperar(lambda: [p.name for p in runtime.glob("wayland-*") if not p.name.endswith(".lock")])
        os.environ["WAYLAND_DISPLAY"] = display[0]
        if not esperar(lambda: self.hypr("monitors"), 30):
            raise AssertionError("el Hyprland de la jaula no tiene monitor:\n" + self.registro("hyprland")[-3000:])
        self.entrada = Entrada(str(runtime / display[0]), self.opcion("input:kb_layout")["str"] or "es")

    def _montar_audio(self):
        pactl = lambda *o: subprocess.run(["pactl", *o], capture_output=True, text=True, timeout=10)
        self.audio = bool(shutil.which("pactl")) and esperar(lambda: pactl("info").returncode == 0, 10)
        if not self.audio:
            return
        for tipo, nombre, clase in (("sink", "altavoz", "Audio/Sink"), ("source", "micro", "Audio/Source/Virtual")):
            pactl("load-module", "module-null-sink", f"sink_name={nombre}", f"media.class={clase}")
            esperar(lambda: pactl(f"set-default-{tipo}", nombre).returncode == 0, 10)

    def arrancar_fondos(self):
        """El demonio que pinta los fondos, para que `wallpaper.sh` tenga a quién pedírselos."""
        self.fondos = bool(shutil.which("awww-daemon"))
        if self.fondos:
            self._lanzar(["awww-daemon"], "awww")
            self.fondos = esperar(lambda: subprocess.run(["awww", "query"], capture_output=True, timeout=10).returncode == 0, 15)
        if self.fondos:  # como el arranque de la sesión: el shell da por hecho que ya hay un fondo puesto
            subprocess.run([str(self.casa / ".config/hypr/scripts/wallpaper.sh")], capture_output=True, timeout=60)

    def arrancar_shell(self):
        """El shell de verdad (`ags run`), con sus estilos compilados."""
        ags = self.casa / ".config/ags"
        subprocess.run([str(ags / "scripts/compilar-css.sh")], capture_output=True, timeout=120)
        proceso = self._lanzar(["ags", "run", str(ags / "app.ts")], "ags")
        responde = lambda: subprocess.run(["ags", "request", "ping"], capture_output=True, timeout=10).returncode == 0
        if not (esperar(lambda: proceso.poll() is not None or responde(), 60) and proceso.poll() is None):
            raise AssertionError("el shell no arranca en la jaula:\n" + self.registro("ags")[-3000:])
        esperar(lambda: self.capas(), 20)
        time.sleep(3)
        return proceso

    def _lanzar(self, orden, nombre, entorno=None):
        with open(f"/tmp/{nombre}.log", "ab") as log:
            p = subprocess.Popen(orden, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                 env={**os.environ, **(entorno or {})})
        self.procesos.append(p)
        return p

    def registro(self, nombre):
        ruta = Path(f"/tmp/{nombre}.log")
        return ruta.read_text(errors="replace") if ruta.exists() else ""

    def cerrar(self):
        for p in reversed(self.procesos):
            p.kill()
            p.wait()

    # ── Lo que Hyprland dice que hay ────────────────────────────────────────
    def hypr(self, *orden):
        r = subprocess.run(["hyprctl", "-j", *orden], capture_output=True, text=True, timeout=10)
        try:
            return json.loads(r.stdout)
        except ValueError:
            return None

    def evaluar(self, lua):
        return subprocess.run(["hyprctl", "eval", lua], capture_output=True, text=True, timeout=10).stdout

    def opcion(self, nombre):
        return self.hypr("getoption", nombre) or {}

    def ventanas(self):
        return [v for v in self.hypr("clients") or [] if v.get("mapped")]

    def activa(self):
        return self.hypr("activewindow") or {}

    def escritorio(self):
        return (self.hypr("activeworkspace") or {}).get("id")

    def capas(self):
        """Espacios de nombres de las superficies layer-shell que están en pantalla."""
        return [c["namespace"] for m in (self.hypr("layers") or {}).values()
                for nivel in m["levels"].values() for c in nivel]

    def ordenes(self):
        return self.apuntes.read_text().splitlines() if self.apuntes.exists() else []

    def pulsar(self, atajo, mientras=None):
        """"SUPER+SHIFT+Q", "XF86AudioMute", "SUPER+mouse_up"…"""
        *mods, tecla = atajo.split("+")
        self.entrada.pulsar(mods, tecla, mientras)

    def abrir_ventana(self, clase):
        self._lanzar(["kitty", "--config", "NONE", "-o", "confirm_os_window_close=0", "--class", clase,
                      "sh", "-c", "sleep 600"], clase)
        ventana = esperar(lambda: next((v for v in self.ventanas() if v["class"] == clase), None), 20)
        if not ventana:
            raise AssertionError(f"no aparece la ventana {clase}:\n" + self.registro(clase)[-1500:])
        direccion = ventana["address"]
        self.evaluar(f'hl.dispatch(hl.dsp.focus({{ window = "address:{direccion}" }}))')
        if not esperar(lambda: self.activa().get("address") == direccion):
            raise AssertionError(f"no se enfocó la ventana {clase}: {self.activa()}")

    def vaciar(self):
        """Sin ventanas y en el escritorio 1, para que cada prueba empiece igual."""
        # Un selector a medias retiene el teclado y arrastraría el fallo a las siguientes. Solo alcanza
        # a los de la jaula: tiene su propio espacio de procesos.
        subprocess.run(["pkill", "-x", "slurp|rofi|wf-recorder"], capture_output=True)
        for v in self.ventanas():
            try:
                os.kill(v["pid"], 9)
            except (ProcessLookupError, PermissionError):
                pass
        esperar(lambda: not self.ventanas())
        self.evaluar("hl.dispatch(hl.dsp.focus({ workspace = 1 }))")
        esperar(lambda: self.escritorio() == 1)
