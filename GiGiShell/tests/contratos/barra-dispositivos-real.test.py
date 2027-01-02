#!/usr/bin/env python3
"""Los indicadores de la barra que dependen de un aparato: batería, USB, Spotify y micrófono, con el shell
de verdad y los aparatos simulados dentro de la jaula (`_dispositivos_falsos.py`), tenga o no este equipo.

UPower y UDisks2 publican las interfaces XML instaladas; el reproductor es MPRIS y el micrófono, una fuente
de PipeWire con un dispositivo. Los volúmenes se montan de verdad (un tmpfs con el nombre del disco) dentro
de la jaula, que no ve ningún disco real. Si falta un programa o paquete, falla: aquí no se salta nada.
Lo que el hardware de verdad haga con la barra lo comprueba `barra-real.test.py`.

Uso: `python3 tests/contratos/barra-dispositivos-real.test.py [Clase.test_...]`."""

import ctypes
import importlib.util
import json
import os
import re
import select
import stat
import struct
import subprocess
import sys
import time
import unittest
import zlib
from pathlib import Path

from _jaula_hyprland import ejecutar_en_jaula, esperar

_espec = importlib.util.spec_from_file_location("barra_real", Path(__file__).with_name("barra-real.test.py"))
b = importlib.util.module_from_spec(_espec)
_espec.loader.exec_module(b)

PROGRAMAS = ("Hyprland", "hyprctl", "kitty", "xkbcli", "dbus-run-session", "ags", "awww", "xdg-dbus-proxy",
             "unshare", "mount", "umount", "pactl", "pw-cli", "pw-record", "pw-play", "pw-dump", "pw-loopback", "wpctl",
             "udisksctl", "busctl", "lsblk", "notify-send", "grim", "cava")
# El `lsblk` de los discos falsos: la salida imita la real y las opciones las valida el de verdad.
LSBLK = r'''#!/usr/bin/env python3
import json, subprocess, sys
opciones = sys.argv[1:]
dispositivo = opciones.pop() if opciones and opciones[-1].startswith("/dev/") else None
real = subprocess.run(["/usr/bin/lsblk", *opciones], capture_output=True, text=True)
if not dispositivo or "desconocid" in real.stderr or "unknown" in real.stderr:
    sys.stdout.write(real.stdout); sys.exit(real.stderr or real.returncode)
banderas, columnas = opciones[0], opciones[1].split(",")
filas = []
for disco, ficha in json.load(open("/tmp/discos.json")).items():
    partes = [{"NAME": disco, "TYPE": "disk", "MODEL": ficha["modelo"], "FSTYPE": "", "LABEL": "", "UUID": "",
               "SIZE": sum(p["tamano"] for p in ficha["particiones"])}]
    partes += [{"NAME": p["nombre"], "TYPE": "part", "MODEL": "", "FSTYPE": p["tipo"], "LABEL": p["etiqueta"],
                "UUID": p["uuid"], "SIZE": p["tamano"]} for p in ficha["particiones"]]
    filas = filas or (partes if dispositivo == "/dev/" + disco else
                      [x for x in partes if dispositivo == "/dev/" + x["NAME"]])
if not filas:
    sys.exit(f"lsblk: {dispositivo}: no es un dispositivo de bloque")
for f in filas[:1] if "d" in banderas else filas:
    if "p" in banderas:
        f = {**f, "NAME": "/dev/" + f["NAME"]}
    print(" ".join(f'{c}="{f[c]}"' for c in columnas) if "P" in banderas else " ".join(str(f[c]) for c in columnas))
'''
GIO = '#!/bin/sh\necho "$*" >> /tmp/gio.log\n'  # «Abrir» no lanza ningún gestor de archivos

FALSOS = None
e = w = None


def falso(orden, **datos):
    """Una orden a los aparatos falsos; devuelve su respuesta."""
    FALSOS.stdin.write(json.dumps({"orden": orden, **datos}) + "\n")
    FALSOS.stdin.flush()
    if not select.select([FALSOS.stdout], [], [], 15)[0]:
        raise AssertionError(f"los aparatos falsos no contestan a «{orden}»")
    respuesta = json.loads(FALSOS.stdout.readline())
    if "error" in respuesta:
        raise AssertionError(f"«{orden}»: {respuesta['error']}")
    return respuesta["valor"]


def bateria(porcentaje=None, estado="descargando", **otros):
    """La batería falsa a `porcentaje`, o sin batería."""
    if porcentaje is None:
        return falso("bateria", IsPresent=False)
    estados = {"cargando": 1, "descargando": 2, "llena": 4, "desconocido": 0}
    falso("bateria", IsPresent=True, Percentage=float(porcentaje), State=estados[estado], **otros)


def preparar(escritorio):
    """Oculta los bloques y la batería del anfitrión antes de arrancar el shell."""
    global FALSOS
    for carpeta in ("/sys/class/block", "/sys/block", "/sys/class/power_supply"):
        if Path(carpeta).is_dir():
            subprocess.run(["mount", "-t", "tmpfs", "none", carpeta], check=True)
    for nombre, guion in (("lsblk", LSBLK), ("gio", GIO)):
        Path("/tmp/falsos", nombre).write_text(guion)
        Path("/tmp/falsos", nombre).chmod(0o755)
    preferencias = json.loads((b.cfg / "preferences.json").read_text())
    preferencias.update({"barraAvisoBateria": True, "barraAvisoBateriaUsaUmbralAhorro": False,
                         "barraAvisoBateriaPct": 20, "batteryBar": True, "spotifyBar": True, "micIndicator": True, "portadaSpotify": True,
                         "microfonoAppsIgnoradas": []})
    b.escribir("preferences.json", preferencias)
    energia = escritorio.casa / ".config/power-save/config.json"
    energia.parent.mkdir(parents=True, exist_ok=True)
    datos = json.loads(energia.read_text() or "{}") if energia.is_file() else {}
    energia.write_text(json.dumps({**datos, "forcePowerSave": False, "thresholdPct": 10,
                                   "hideSpotifyBar": True}))
    FALSOS = subprocess.Popen([sys.executable, "-B", str(Path(__file__).with_name("_dispositivos_falsos.py"))],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open("/tmp/falsos.log", "w"),
                              text=True)
    if "listo" not in FALSOS.stdout.readline():
        raise AssertionError("no arrancan los aparatos falsos:\n" + Path("/tmp/falsos.log").read_text()[-3000:])
    # Solo los falsos montan. El shell arranca sin capacidades, como en tu sesión: con ellas bwrap se niega
    # a correr y GTK no carga ninguna imagen.
    ctypes.CDLL(None).prctl(47, 4, 0, 0, 0)  # PR_CAP_AMBIENT, PR_CAP_AMBIENT_CLEAR_ALL


def setUpModule():
    global e, w
    b.setUpModule(preparar)
    e, w = b.e, b.w


def tearDownModule():
    if FALSOS:
        FALSOS.kill()
        FALSOS.wait()
    b.tearDownModule()


def ancho_capsula():
    return b.capsula().get_extents(w.Atspi.CoordType.WINDOW).width


def avisos():
    """Lo que el shell lleva guardado de las notificaciones."""
    try:
        return (b.cfg / "notifications.json").read_text()
    except OSError:
        return ""


class Aparato(b.Caso):
    abrir_ajustes = b.Interruptores.abrir_ajustes
    conmutar = b.Interruptores.conmutar


# ── Batería ──────────────────────────────────────────────────────────────────
class Bateria(Aparato):
    FICHERO = "modulos/barra/indicadores/energia/Bateria.tsx"

    def setUp(self):
        super().setUp()
        self.addCleanup(bateria)

    def poner(self, porcentaje):
        """Enchufa la batería y deja el puntero sobre ella, donde sale su ficha."""
        sin = ancho_capsula()
        bateria(porcentaje)
        self.hasta(lambda: ancho_capsula() > sin, f"hay batería y la cápsula no la enseña. {b.rompe(self.FICHERO)}")
        time.sleep(0.6)
        caja = b.capsula().get_extents(w.Atspi.CoordType.WINDOW)
        for x in range(caja.x + 4, caja.x + caja.width, 8):
            e.entrada.mover(x, caja.y + caja.height // 2)
            time.sleep(0.7)
            if self.ficha():
                return
        self.fail(f"ningún punto de la cápsula enseña la ficha de la batería: {w.textos()}. {b.rompe(self.FICHERO)}")

    def ficha(self):
        return next((t for t in w.textos() if re.match(r"\s*-?\d+%", t)), None)

    def muestra(self, *trozos):
        self.hasta(lambda: self.ficha() and all(t in self.ficha() for t in trozos),
                   lambda: f"la ficha no dice {trozos}: {self.ficha()!r}. {b.rompe(self.FICHERO)}")

    def test_aparece_y_desaparece(self):
        sin = ancho_capsula()
        for _ in range(3):
            bateria(55)
            self.hasta(lambda: ancho_capsula() > sin, f"aparece una batería y no se ve. {b.rompe(self.FICHERO)}")
            bateria()
            self.hasta(lambda: ancho_capsula() == sin, "se quita la batería y su hueco sigue")
        self.poner(55)
        bateria()  # con la ficha abierta
        self.hasta(lambda: ancho_capsula() == sin and not self.ficha(), "se quita con el puntero encima y sigue")

    def test_niveles_y_estados_en_la_ficha(self):
        self.poner(50)
        for nivel in (0, 1, 9, 10, 11, 15, 16, 20, 50, 99, 100):
            with self.subTest(nivel=nivel):
                bateria(nivel, TimeToEmpty=7200, TimeToFull=0, EnergyRate=12.5)
                self.muestra(f"{nivel}%", "↓ 2 h 0 min", "12,5 W")
        bateria(40, "cargando", TimeToFull=300, TimeToEmpty=0, EnergyRate=30.0)
        self.muestra("40%", "↑ 5 min", "↑ 30,0 W")
        bateria(100, "llena", TimeToFull=0, EnergyRate=0.0)
        self.muestra("100%", "✓")
        bateria(100, "cargando")
        self.muestra("100%", "✓")
        bateria(60, TimeToEmpty=0, EnergyRate=0.0)
        self.muestra("60%")
        self.assertNotRegex(self.ficha(), "[↓↑✓]")

    def test_lecturas_fuera_de_rango(self):
        self.poner(50)
        for porcentaje, estado, otros in ((150, "descargando", {}), (-5, "descargando", {}),
                                          (50, "desconocido", {"TimeToEmpty": -1, "EnergyRate": -8.0}),
                                          (100, "cargando", {"TimeToFull": 10**9})):
            with self.subTest(lectura=(porcentaje, estado)):
                bateria(porcentaje, estado, **otros)
                self.muestra(f"{porcentaje}%")
                self.assertEqual(b.capas(), b.BARRA)

    def test_la_bateria_baja_asoma_la_barra_oculta(self):
        ficheros = b.rompe("modulos/barra/Barra.tsx", "servicios/energia/avisoBateriaBarra.ts")
        oculta = lambda: not b.barra_a_la_vista()

        def ocultar():
            b.orden("ags", "request", "toggle-bar")
            self.hasta(oculta, "toggle-bar no oculta la barra")
            time.sleep(0.5)

        def sigue_oculta(motivo):
            time.sleep(1.5)
            self.assertTrue(oculta(), f"la barra asoma {motivo}. {ficheros}")

        self.addCleanup(lambda: oculta() and b.orden("ags", "request", "toggle-bar"))
        bateria(50)
        ocultar()
        sigue_oculta("con la batería al 50 %")
        # Como UPower: enchufar cambia el estado y el nivel se mueve después, nunca los dos a la vez.
        bateria(50, "cargando")
        bateria(18, "cargando")
        sigue_oculta("cargando")
        bateria(18)
        self.hasta(b.barra_a_la_vista, f"se desenchufa con poca batería y no asoma. {ficheros}")
        ocultar()
        bateria(50)
        bateria(0)
        sigue_oculta("con la lectura transitoria de 0 %")
        bateria(21)
        sigue_oculta("por encima del umbral")
        bateria(20)
        self.hasta(b.barra_a_la_vista, f"baja al umbral y la barra no asoma. {ficheros}")
        ocultar()
        bateria(19)
        sigue_oculta("otra vez sin haber salido del aviso")

    def test_la_bateria_baja_enciende_el_ahorro(self):
        ficheros = b.rompe("servicios/energia/powerState.ts", "modulos/barra/componentes/IndicadorModo.tsx")
        bateria(11)
        time.sleep(1.5)
        self.assertFalse(b.se_ve(b.AHORRO), "ahorro por encima de su umbral")
        for _ in range(2):
            bateria(10)
            self.hasta(lambda: b.se_ve(b.AHORRO), f"batería en el umbral y sin modo ahorro. {ficheros}")
            bateria(10, "cargando")
            self.hasta(lambda: not b.se_ve(b.AHORRO), f"cargando y sigue el ahorro. {ficheros}")

    def test_interruptor(self):
        sin = ancho_capsula()
        bateria(55)
        self.hasta(lambda: ancho_capsula() > sin, "la batería no se ve")
        self.conmutar("batteryBar", "bateria", visto=lambda si: (ancho_capsula() > sin) == si)


# ── USB ──────────────────────────────────────────────────────────────────────
def particion(nombre, etiqueta, uuid, tipo="vfat", **otros):
    return {"nombre": nombre, "etiqueta": etiqueta, "tipo": tipo, "uuid": uuid, "tamano": 64 << 20, **otros}


class Usb(Aparato):
    FICHERO = "modulos/barra/indicadores/sistema/Usb.tsx"

    def setUp(self):
        super().setUp()
        self.enchufados = []
        self.addCleanup(self.sacar_todos)
        falso("olvidar")
        falso("reparacion", bien=True)
        Path("/tmp/gio.log").unlink(missing_ok=True)

    def sacar_todos(self):
        presentes = json.loads(Path("/tmp/discos.json").read_text())
        for disco in [d for d in self.enchufados if d in presentes]:
            falso("tirar", disco=disco)
        self.hasta(lambda: not b.se_ve(b.USB), f"sin discos y el icono sigue. {b.rompe(self.FICHERO)}")

    def enchufar(self, disco, particiones, fabricante="Marca", modelo="Falsa", **otros):
        falso("enchufar", disco=disco, fabricante=fabricante, modelo=modelo, particiones=particiones, **otros)
        self.enchufados.append(disco)

    def icono(self):
        self.hasta(lambda: b.se_ve(b.USB), f"se enchufa un USB y no aparece su icono. "
                   + b.rompe(self.FICHERO, "servicios/usb/udisks.ts"))
        return b.nodos(b.USB)[0]  # la etiqueta: el nombre del botón arrastra el menú abierto

    def filas(self):
        return [t for r, t, _ in w.todos() if r == "menu item"]

    def abrir(self, dispositivo="Marca Falsa"):
        """Abre el menú de la barra y el submenú de `dispositivo`."""
        if not self.filas():
            b.raton(b.centro(self.icono()))
        self.hasta(lambda: dispositivo in self.filas(), lambda: f"el menú no lista «{dispositivo}»: {self.filas()}. "
                   + b.rompe(self.FICHERO, "servicios/usb/modelo.ts"))
        if "Expulsar" not in self.filas():
            w.pulsar(dispositivo, "menu item")
        self.hasta(lambda: "Expulsar" in self.filas(), lambda: f"sin submenú: {self.filas()}")

    def elegir(self, fila):
        w.pulsar(next(t for t in self.filas() if t.startswith(fila)), "menu item")
        time.sleep(0.6)

    def llamadas(self):
        return [(metodo, ruta.rsplit("/", 1)[1]) for metodo, ruta, *_ in falso("llamadas")]

    def cerrar_menu(self):
        # Con un submenú desplegado GTK gasta el primer clic fuera en plegarlo; el segundo cierra el menú.
        for _ in range(2):
            if self.filas():
                b.raton(b.centro(self.icono()))
        self.hasta(lambda: not self.filas(), lambda: f"el menú USB no se cierra: {self.filas()}. {b.rompe(self.FICHERO)}")

    def test_enchufar_abrir_el_menu_y_tirar_del_cable(self):
        self.assertFalse(b.se_ve(b.USB), "hay icono de USB sin discos")
        for _ in range(2):
            self.enchufar("sdz", [particion("sdz1", "PRUEBA", "AB12-CD34")])
            punto = b.centro(self.icono())
            for _ in range(3):
                b.raton(punto)
                self.hasta(lambda: "Marca Falsa" in self.filas(), f"el clic no abre el menú. {b.rompe(self.FICHERO)}")
                b.raton(punto)
                self.hasta(lambda: not self.filas(), "el segundo clic no cierra el menú")
            self.abrir()
            falso("tirar", disco="sdz")  # con el menú abierto
            self.hasta(lambda: not b.se_ve(b.USB) and not self.filas(),
                       f"se tira del cable y queda el icono o el menú. {b.rompe(self.FICHERO)}")

    def test_que_unidades_y_volumenes_se_listan(self):
        self.enchufar("sdv", [particion("sdv1", "INTERNO", "0000-0001")], "Disco", "Interno", bus="ata")
        self.enchufar("sdw", [], "Lector", "Vacio", medio=False)
        time.sleep(1.5)
        self.assertFalse(b.se_ve(b.USB), "un disco interno o un lector sin tarjeta cuentan como USB")
        self.enchufar("sdx", [particion("sdx1", "ETIQUETA de 32 letras, como NTFS", "0000-0002")], "", "")
        self.enchufar("sdy", [particion("sdy1", "DATOS", "0000-0003"),
                              particion("sdy2", "RESERVADA", "0000-0004", ignorar=True),
                              particion("sdy3", "CIFRADA", "0000-0005", "crypto_LUKS", uso="crypto")])
        self.enchufar("sdz", [particion("sdz1", "UNO", "0000-0006"), particion("sdz2", "DOS", "0000-0007", "ext4")],
                      "Otra", "Marca")
        b.raton(b.centro(self.icono()))
        self.hasta(lambda: len(self.filas()) == 3, lambda: f"no hay tres unidades: {self.filas()}")
        self.assertIn("Marca Falsa", self.filas())
        self.assertIn("Otra Marca", self.filas())
        self.assertTrue(any(f.startswith("ETIQUETA ") for f in self.filas()), "sin modelo no usa la etiqueta")
        self.assertEqual(b.capas(), b.BARRA)
        self.abrir("Marca Falsa")
        self.assertFalse(any("RESERVADA" in f or "CIFRADA" in f for f in self.filas()),
                         f"lista volúmenes ocultos o cifrados: {self.filas()}")
        self.cerrar_menu()
        self.abrir("Otra Marca")
        for fila in ("Abrir UNO", "Abrir DOS"):
            self.assertIn(fila, self.filas(), "con dos volúmenes no los distingue")
        self.cerrar_menu()

    def test_montar_abrir_y_expulsar(self):
        ficheros = b.rompe("servicios/usb/acciones.ts") + ", hypr/scripts/usb-open.sh y usb-eject.sh"
        self.enchufar("sdz", [particion("sdz1", "PRUEBA", "AB12-CD34")])
        self.abrir()
        self.elegir("PRUEBA")
        self.hasta(lambda: falso("montados") == ["/run/media/jaula/PRUEBA"],
                   f"la fila del volumen no lo monta. {ficheros}", 15)
        self.assertIn(("Mount", "sdz1"), self.llamadas())
        self.assertFalse(Path("/tmp/gio.log").exists(), "montar no debe abrir el gestor de archivos")
        self.cerrar_menu()
        self.abrir()
        self.hasta(lambda: any("libres de" in f for f in self.filas()),
                   lambda: f"montado y sin espacio libre: {self.filas()}. {b.rompe('servicios/usb/udisks.ts')}")
        self.elegir("Abrir")
        self.hasta(lambda: Path("/tmp/gio.log").exists(), f"«Abrir» no abre el volumen. {ficheros}", 15)
        self.assertEqual(Path("/tmp/gio.log").read_text().strip(), "open /run/media/jaula/PRUEBA")
        self.cerrar_menu()
        falso("olvidar")
        self.abrir()
        self.elegir("Expulsar")
        self.hasta(lambda: not b.se_ve(b.USB), f"«Expulsar» no retira el disco. {ficheros}", 15)
        self.assertEqual(self.llamadas(), [("Unmount", "sdz1"), ("PowerOff", "sdz")])
        self.assertEqual(falso("montados"), [])
        self.hasta(lambda: "Expulsado" in avisos(), f"expulsado sin aviso. {ficheros}")

    def test_volumen_sucio_y_reparar(self):
        ficheros = b.rompe("servicios/usb/udisks.ts") + " y hypr/scripts/usb-repair.sh"
        marca = Path(os.environ["XDG_RUNTIME_DIR"], "gigishell-usb-sucios", "AB12-CD34")
        marca.parent.mkdir(mode=0o700, exist_ok=True)
        self.addCleanup(lambda: marca.unlink(missing_ok=True))
        self.enchufar("sdz", [particion("sdz1", "PRUEBA", "AB12-CD34")])
        self.abrir()
        self.assertNotIn("Reparar", self.filas())
        self.cerrar_menu()
        for bien, aviso in ((False, "Reparación incompleta"), (True, "Volumen reparado")):
            with self.subTest(sale_bien=bien):
                marca.touch()
                falso("reparacion", bien=bien)
                falso("olvidar")
                self.abrir()
                self.hasta(lambda: "Reparar" in self.filas(), f"volumen sucio y no ofrece repararlo. {ficheros}")
                self.elegir("Reparar")
                self.hasta(lambda: aviso in avisos(), f"«Reparar» no acaba en «{aviso}». {ficheros}", 20)
                self.assertIn(("Repair", "sdz1"), self.llamadas())
                self.assertEqual(marca.exists(), not bien)
                self.cerrar_menu()


# ── Spotify ──────────────────────────────────────────────────────────────────
PISTA = "4uLU6hMCjMI75M1A2tKUQC"


def png_magenta(ruta):
    def trozo(tipo, datos):
        return struct.pack(">I", len(datos)) + tipo + datos + struct.pack(">I", zlib.crc32(tipo + datos))

    filas = (b"\0" + b"\xff\x00\xff" * 64) * 64
    ruta.write_bytes(b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, 2, 0, 0, 0))
                     + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b""))


def magentas():
    """Cuántos píxeles magenta (la carátula de prueba) hay en la franja de la barra."""
    imagen = subprocess.run(["grim", "-g", "0,0 1920x39", "-t", "ppm", "-"], capture_output=True, timeout=15).stdout
    puntos = imagen.split(b"\n", 3)[-1]
    return sum(1 for i in range(0, len(puntos) - 2, 3) if puntos[i] > 200 and puntos[i + 1] < 60 and puntos[i + 2] > 200)


class Spotify(Aparato):
    FICHERO = "modulos/barra/multimedia/spotify/ReproduccionSpotify.tsx"

    def setUp(self):
        super().setUp()
        self.addCleanup(self.cerrar)
        falso("olvidar")

    def cerrar(self):
        falso("cerrar_spotify")
        self.hasta(lambda: not b.nodos("Canción de prueba"), "cerrado Spotify, su pastilla sigue")

    def sonar(self, estado="Paused", titulo="Canción de prueba", artista="Grupo de prueba", **otros):
        falso("spotify", estado=estado, titulo=titulo, artista=artista,
              pista=otros.pop("pista", f"/com/spotify/track/{PISTA}"), **otros)

    def se_lee(self, *textos):
        self.hasta(lambda: all(b.se_ve(t) for t in textos),
                   lambda: f"la pastilla no enseña {textos}: {w.textos()}. "
                   + b.rompe(self.FICHERO, "servicios/multimedia/mpris.ts"))

    def llamadas(self):
        return [[metodo, *args] for metodo, ruta, *args in falso("llamadas") if ruta.endswith("MediaPlayer2")]

    def pulsar(self, boton="mouse:272"):
        b.raton(b.centro(next(n for _, t, n in w.todos() if t == "Canción de prueba")), boton)

    def test_pista_caratula_y_cierre(self):
        portada = Path("/tmp/portada.png")
        png_magenta(portada)
        falso("spotify", estado="Stopped")
        time.sleep(1.5)
        self.assertFalse(b.se_ve(b.SPOTIFY), "Spotify sin nada seleccionado enseña una pastilla vacía")
        self.assertEqual(magentas(), 0)
        for _ in range(2):
            self.sonar(arte=portada.as_uri())
            self.se_lee(b.SPOTIFY, "Canción de prueba", "Grupo de prueba")
            self.hasta(lambda: magentas() > 100, lambda: f"la carátula local no se pinta: {magentas()} píxeles. "
                       + b.rompe("modulos/barra/multimedia/spotify/CaratulaCompacta.tsx"))
            self.cerrar()
            self.assertFalse(b.se_ve(b.SPOTIFY))

    def test_clic_pausa_y_reanuda(self):
        ficheros = b.rompe(self.FICHERO, "servicios/multimedia/espectro.ts")
        self.sonar()
        self.se_lee("Canción de prueba")
        self.pulsar()
        self.hasta(lambda: ["PlayPause"] in self.llamadas(), f"el clic en pausa no reanuda. {ficheros}")
        # El audio de Spotify suena en este equipo: el clic lo pausa por MPRIS.
        silencio = Path("/tmp/silencio.wav")
        silencio.write_bytes(b"RIFF" + struct.pack("<I", 36 + 48000 * 60 * 2) + b"WAVEfmt "
                             + struct.pack("<IHHIIHH", 16, 1, 1, 48000, 96000, 2, 16) + b"data"
                             + struct.pack("<I", 48000 * 60 * 2) + bytes(48000 * 60 * 2))
        musica = self.lanzar("pw-play", "-P", "{ application.name = spotify node.name = spotify }", str(silencio))
        self.hasta(lambda: b.procesos_con("cava"), f"sonando aquí y sin la onda (cava). {ficheros}", 10)
        falso("olvidar")
        self.pulsar()
        self.hasta(lambda: ["PlayPause"] in self.llamadas(), f"sonando aquí, el clic no pausa. {ficheros}")
        self.matar(musica)
        self.hasta(lambda: not b.procesos_con("cava"), f"en pausa y cava sigue. {ficheros}", 15)
        # Suena en otro equipo: se pausa allí por MPRIS, sin traer el audio.
        self.sonar("Playing")
        time.sleep(1)
        falso("olvidar")
        self.pulsar()
        self.hasta(lambda: self.llamadas() == [["PlayPause"]],
                   lambda: f"sonando en otro equipo, el clic manda {self.llamadas() or 'nada'}. {ficheros}", 12)

    def test_anuncios_y_textos_limite(self):
        self.sonar(pista="/com/spotify/ad/uno")
        self.se_lee("Anuncio · 1")
        self.sonar(titulo="otro", pista="/com/spotify/ad/dos")
        self.se_lee("Anuncio · 2")
        self.sonar()
        self.se_lee("Canción de prueba", "Grupo de prueba")
        self.sonar(artista="")
        self.se_lee("Canción de prueba", "Artista desconocido")
        ancho = lambda: b.capas() == b.BARRA and len(w.textos())
        self.sonar(titulo="título larguísimo " * 300, artista="artista " * 300)
        self.hasta(lambda: any(t.startswith("título larguísimo") for t in w.textos()), "no llega el título largo")
        etiqueta = next(n for _, t, n in w.todos() if t.startswith("título larguísimo"))
        self.assertLess(etiqueta.get_extents(w.Atspi.CoordType.WINDOW).width, 300, "el título no se recorta")
        self.assertTrue(ancho())
        self.sonar(titulo="<b>&amp; \"comillas\"</b>")
        self.se_lee("<b>&amp; \"comillas\"</b>")

    def test_clic_derecho_lleva_a_su_ventana(self):
        e.evaluar("hl.dispatch(hl.dsp.focus({ workspace = 2 }))")
        self.ventana("spotify", "Spotify")
        self.hasta(lambda: e.activa().get("class") == "spotify", "no abre la ventana de prueba", 20)
        e.evaluar("hl.dispatch(hl.dsp.focus({ workspace = 1 }))")
        self.sonar()
        self.se_lee("Canción de prueba")
        self.pulsar("mouse:273")
        self.hasta(lambda: e.activa().get("class") == "spotify",
                   f"el clic derecho no lleva a Spotify. {b.rompe(self.FICHERO, 'servicios/multimedia/mediaClient.ts')}")

    def test_interruptor(self):
        self.sonar()
        self.se_lee("Canción de prueba")
        self.conmutar("spotifyBar", "spotify", visto=lambda si: b.se_ve("Canción de prueba") == si)

    def test_el_ahorro_esconde_la_pastilla(self):
        self.addCleanup(bateria)
        self.sonar()
        self.se_lee("Canción de prueba")
        bateria(5)
        self.hasta(lambda: not b.se_ve("Canción de prueba"),
                   f"en ahorro la pastilla sigue. {b.rompe('servicios/energia/powerState.ts')}")
        bateria(80)
        self.se_lee("Canción de prueba")


# ── Micrófono ────────────────────────────────────────────────────────────────
class Microfono(Aparato):
    FICHERO = "servicios/multimedia/estadoIndicadorMicrofono.ts"

    def setUp(self):
        super().setUp()
        self.addCleanup(lambda: Path("/tmp/micro.wav").unlink(missing_ok=True))
        self.addCleanup(b.orden, "pactl", "set-default-source", "micro")

    def orden_de_pipewire(self, *ordenes):
        """Un `pw-cli` abierto: lo que crea existe mientras siga vivo."""
        cli = subprocess.Popen(["pw-cli"], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, text=True, start_new_session=True)
        self.propios.append(cli)
        for linea in ordenes:
            cli.stdin.write(linea + "\n")
            cli.stdin.flush()
        return cli

    def enchufar(self):
        """Un micrófono «de verdad» para la barra: una fuente que cuelga de un dispositivo de PipeWire."""
        aparato = self.orden_de_pipewire("create-device spa-device-factory factory.name=api.alsa.enum.udev "
                                         "media.class=Audio/Device device.name=microfono-falso")
        hallado = lambda: re.search(r"id (\d+),(?:(?!\bid \d+,).)*?microfono-falso",
                                    b.orden("pw-cli", "ls", "Device"), re.S)
        self.hasta(hallado, "PipeWire no crea el dispositivo falso")
        fuente = self.lanzar("pw-loopback", "--capture-props={ media.class=Audio/Sink node.name=entrada-falsa }",
                             "--playback-props={ media.class=Audio/Source node.name=microfisico "
                             f"device.id={hallado()[1]} audio.position=[MONO] }}")
        self.hasta(lambda: "microfisico" in b.orden("pactl", "list", "short", "sources"), "sin fuente falsa")
        self.por_defecto("microfisico")
        return aparato, fuente

    def por_defecto(self, fuente):
        b.orden("pactl", "set-default-source", fuente)
        self.hasta(lambda: b.orden("pactl", "get-default-source") == fuente, f"{fuente} no queda por defecto")
        time.sleep(0.5)

    def silenciado(self):
        return "MUTED" in b.orden("wpctl", "get-volume", "@DEFAULT_AUDIO_SOURCE@")

    def grabar(self, *opciones):
        return self.lanzar("pw-record", *opciones, "/tmp/micro.wav")

    def icono(self):
        return next((g for g in b.MICROS if b.se_ve(g)), None)

    def se_enciende(self):
        self.hasta(self.icono, f"una aplicación usa el micrófono y la barra no avisa: {w.textos()}. "
                   + b.rompe(self.FICHERO, "servicios/multimedia/capturasMicrofono.ts"), 12)

    def se_apaga(self, motivo):
        self.hasta(lambda: not self.icono(), f"{motivo} y el aviso del micrófono sigue. {b.rompe(self.FICHERO)}", 12)

    def sigue_apagado(self, motivo):
        time.sleep(2.5)
        self.assertIsNone(self.icono(), f"{motivo} enciende el micrófono. "
                          + b.rompe("servicios/multimedia/capturasMicrofono.ts", "servicios/multimedia/origenCapturas.ts"))

    def test_captura_silencio_y_fin(self):
        self.enchufar()
        self.sigue_apagado("un micrófono que nadie usa")
        for _ in range(2):
            grabadora = self.grabar()
            self.se_enciende()
            normal, mudo = self.icono(), None
            for esperado in (True, False):
                b.raton(b.centro(b.nodos(self.icono())[0]), "mouse:273")
                self.hasta(lambda: self.silenciado() == esperado,
                           f"el clic derecho no alterna el silencio del micrófono. {b.rompe(self.FICHERO)}")
                self.hasta(lambda: (self.icono() == normal) != esperado, "el icono no refleja el silencio")
            self.matar(grabadora)
            self.se_apaga("se cierra la captura")

    def test_lo_que_no_es_el_microfono(self):
        self.grabar()
        self.sigue_apagado("grabar una fuente virtual sin dispositivo")
        self.enchufar()
        for proceso in list(self.propios):
            if proceso.args[0] == "pw-record":
                self.matar(proceso)
        self.grabar("-P", "{ stream.capture.sink = true }")
        self.sigue_apagado("grabar lo que suena por el altavoz")

    def test_con_una_fuente_virtual_por_defecto(self):
        # Un filtro de ruido (EasyEffects…) deja por defecto una fuente «Audio/Source/Virtual».
        self.enchufar()
        self.por_defecto("micro")
        self.grabar()
        self.se_enciende()
        self.assertEqual(self.icono(), b.MICROS[0], f"sale silenciado sin estarlo. {b.rompe(self.FICHERO)}")
        for silenciado in ("yes", "no"):
            b.raton(b.centro(b.nodos(self.icono())[0]), "mouse:273")
            self.hasta(lambda: b.orden("pactl", "get-source-mute", "microfisico").endswith(silenciado),
                       f"el clic derecho no alterna el silencio del micrófono físico. {b.rompe(self.FICHERO)}")
            self.hasta(lambda: self.icono() == b.MICROS[silenciado == "yes"], "el icono no refleja el silencio")

    def test_el_microfono_desaparece_mientras_graban(self):
        aparato, fuente = self.enchufar()
        self.grabar()
        self.se_enciende()
        self.matar(fuente)
        self.matar(aparato)
        self.se_apaga("se desenchufa el micrófono")

    def test_interruptor(self):
        self.enchufar()
        self.grabar()
        self.se_enciende()
        self.conmutar("micIndicator", "indicadorMicrofono", visto=lambda si: bool(self.icono()) == si)


def nodo_de_bloque():
    """Cualquier nodo de bloque del equipo, para que los discos falsos pasen `[[ -b ]]`: nadie lo abre
    (ni puede: es de root) y en la jaula no hay otro."""
    for nodo in sorted(Path("/dev").glob("zram*")) + sorted(Path("/dev").glob("loop[0-9]*")):
        if stat.S_ISBLK(nodo.stat().st_mode):
            return str(nodo)


if __name__ == "__main__":
    opciones = ()
    nodo = None
    if not os.environ.get("GIGI_JAULA"):
        nodo = nodo_de_bloque()
        if nodo:
            opciones = ("--dev-bind", nodo, "/dev/gigi-bloque")
    # El espacio de montajes propio deja simular /sys y montar los discos falsos sin salir de la jaula.
    ejecutar_en_jaula(__file__, PROGRAMAS, exigir=True, opciones=opciones,
                      envoltorio=("unshare", "--user", "--map-current-user", "--keep-caps", "--mount", "--"),
                      requisitos=(("nodo de bloque zram o loop", nodo is not None),
                                  ("módulo Python gi", importlib.util.find_spec("gi") is not None)))
    unittest.main(verbosity=2)
