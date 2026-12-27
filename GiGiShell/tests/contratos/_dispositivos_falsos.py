#!/usr/bin/env python3
"""Dispositivos falsos de la jaula: UPower y UDisks2 en su bus de sistema privado y un reproductor MPRIS en
el de sesión. Recibe órdenes en JSON, una por línea, y contesta igual. No es un test.

Las interfaces de UPower y UDisks2 son las XML instaladas: fijar una propiedad que ya no esté ahí es un
error, así que una actualización que las cambie se nota. MPRIS no instala XML; es la de su especificación."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from gi.repository import Gio, GLib

INTERFACES = Path("/usr/share/dbus-1/interfaces")
MPRIS = """<node>
 <interface name="org.mpris.MediaPlayer2">
  <method name="Raise"/><method name="Quit"/>
  <property name="CanQuit" type="b" access="read"/><property name="CanRaise" type="b" access="read"/>
  <property name="HasTrackList" type="b" access="read"/><property name="Identity" type="s" access="read"/>
  <property name="DesktopEntry" type="s" access="read"/><property name="SupportedUriSchemes" type="as" access="read"/>
  <property name="SupportedMimeTypes" type="as" access="read"/>
 </interface>
 <interface name="org.mpris.MediaPlayer2.Player">
  <method name="Next"/><method name="Previous"/><method name="Pause"/><method name="PlayPause"/>
  <method name="Stop"/><method name="Play"/>
  <method name="Seek"><arg name="Offset" type="x" direction="in"/></method>
  <method name="SetPosition"><arg type="o" direction="in"/><arg type="x" direction="in"/></method>
  <method name="OpenUri"><arg name="Uri" type="s" direction="in"/></method>
  <property name="PlaybackStatus" type="s" access="read"/><property name="LoopStatus" type="s" access="read"/>
  <property name="Rate" type="d" access="read"/><property name="Shuffle" type="b" access="read"/>
  <property name="Metadata" type="a{sv}" access="read"/><property name="Volume" type="d" access="read"/>
  <property name="Position" type="x" access="read"/><property name="MinimumRate" type="d" access="read"/>
  <property name="MaximumRate" type="d" access="read"/><property name="CanGoNext" type="b" access="read"/>
  <property name="CanGoPrevious" type="b" access="read"/><property name="CanPlay" type="b" access="read"/>
  <property name="CanPause" type="b" access="read"/><property name="CanSeek" type="b" access="read"/>
  <property name="CanControl" type="b" access="read"/>
 </interface>
</node>"""

SISTEMA = Gio.bus_get_sync(Gio.BusType.SYSTEM)
SESION = Gio.bus_get_sync(Gio.BusType.SESSION)
LLAMADAS = []


def vacio(firma):
    """El valor neutro de una firma D-Bus, para las propiedades que nadie fija."""
    if firma.startswith("a"):
        return {} if firma.startswith("a{") else b"\0" if firma == "ay" else []
    if firma.startswith("("):
        return tuple(vacio(f) for f in firma[1:-1])
    return {"b": False, "s": "", "o": "/", "g": "", "d": 0.0}.get(firma, 0)


def instalada(fichero, nombre):
    # Las XML de UPower citan entidades que solo define su documentación: GLib no las traga.
    xml = re.sub(r"&(?!(?:amp|lt|gt|quot|apos);|#)\w+;", "", (INTERFACES / fichero).read_text())
    return next(i for i in Gio.DBusNodeInfo.new_for_xml(xml).interfaces if i.name == nombre)


def upower(nombre):
    return instalada(f"{nombre}.xml", nombre)


def udisks(nombre):
    return instalada("org.freedesktop.UDisks2.xml", f"org.freedesktop.UDisks2.{nombre}")


class Objeto:
    """Un objeto exportado: todas las propiedades de sus interfaces, con las que se den y el resto vacías."""

    def __init__(self, bus, ruta, interfaces, al_llamar=None):
        self.bus, self.ruta, self.al_llamar = bus, ruta, al_llamar
        self.info = {info.name: info for info, _ in interfaces}
        self.props = {info.name: {p.name: self.variante(info, p.name, vacio(p.signature))
                                  for p in info.properties} for info, _ in interfaces}
        for info, valores in interfaces:
            for clave, valor in valores.items():
                self.props[info.name][clave] = self.variante(info, clave, valor)
        self.registros = [bus.register_object(ruta, i, self.metodo, self.leer, None) for i in self.info.values()]

    def variante(self, info, clave, valor):
        propiedad = info.lookup_property(clave)
        if propiedad is None:
            raise KeyError(f"{info.name} ya no tiene la propiedad {clave}: cambió la interfaz instalada")
        return GLib.Variant(propiedad.signature, valor)

    def leer(self, _bus, _quien, _ruta, interfaz, clave):
        return self.props[interfaz][clave]

    def poner(self, interfaz, **valores):
        cambios = {k: self.variante(self.info[interfaz], k, v) for k, v in valores.items()}
        self.props[interfaz].update(cambios)
        self.bus.emit_signal(None, self.ruta, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                             GLib.Variant("(sa{sv}as)", (interfaz, cambios, [])))

    def metodo(self, _bus, _quien, ruta, interfaz, nombre, args, invocacion):
        LLAMADAS.append([nombre, ruta, *[a for a in args.unpack() if not isinstance(a, dict)]])
        try:
            respuesta = self.al_llamar(self, interfaz, nombre, args.unpack()) if self.al_llamar else None
            invocacion.return_value(respuesta)
        except Exception as error:  # el fallo vuelve a quien llamó, como en el servicio real
            invocacion.return_dbus_error("org.freedesktop.UDisks2.Error.Failed", str(error))

    def quitar(self):
        for registro in self.registros:
            self.bus.unregister_object(registro)


def poseer(bus, nombre):
    bus.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "RequestName",
                  GLib.Variant("(su)", (nombre, 0)), None, 0, -1, None)


# ── UPower ───────────────────────────────────────────────────────────────────
RUTA_BATERIA = "/org/freedesktop/UPower/devices/battery_BAT0"
RUTA_RESUMEN = "/org/freedesktop/UPower/devices/DisplayDevice"
DISPOSITIVO = "org.freedesktop.UPower.Device"


class Energia:
    def __init__(self):
        self.presente = False
        valores = {"Type": 2, "PowerSupply": True, "IsPresent": False, "Percentage": 100.0, "State": 4}
        self.objetos = [Objeto(SISTEMA, r, [(upower(DISPOSITIVO), {**valores, "NativePath": "BAT0"})])
                        for r in (RUTA_BATERIA, RUTA_RESUMEN)]
        demonio = upower("org.freedesktop.UPower")
        self.demonio = Objeto(SISTEMA, "/org/freedesktop/UPower", [(demonio, {"DaemonVersion": "1.90"})],
                              self.al_llamar)
        poseer(SISTEMA, "org.freedesktop.UPower")

    def al_llamar(self, _objeto, _interfaz, nombre, _args):
        if nombre == "EnumerateDevices":
            return GLib.Variant("(ao)", ([RUTA_BATERIA] if self.presente else [],))
        if nombre == "GetDisplayDevice":
            return GLib.Variant("(o)", (RUTA_RESUMEN,))
        if nombre == "GetCriticalAction":
            return GLib.Variant("(s)", ("PowerOff",))

    def poner(self, **valores):
        self.presente = valores.get("IsPresent", self.presente)
        if self.presente and "State" in valores:
            self.demonio.poner("org.freedesktop.UPower", OnBattery=valores["State"] == 2)
        for objeto in self.objetos:
            objeto.poner(DISPOSITIVO, **valores)


# ── UDisks2 ──────────────────────────────────────────────────────────────────
RAIZ_UDISKS = "/org/freedesktop/UDisks2"
ADMINISTRADOR = """<node><interface name="org.freedesktop.DBus.ObjectManager">
 <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
 <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
 <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal>
</interface></node>"""
FICHA_DISCOS = Path("/tmp/discos.json")  # lo que lee el `lsblk` falso de la prueba


class Discos:
    def __init__(self):
        self.objetos, self.discos, self.reparado = {}, {}, True
        info = Gio.DBusNodeInfo.new_for_xml(ADMINISTRADOR).interfaces[0]
        SISTEMA.register_object(RAIZ_UDISKS, info, self.listar, None, None)
        self.publicar(f"{RAIZ_UDISKS}/Manager", [(udisks("Manager"), {"Version": "2.10.1"})])
        self.apuntar()
        poseer(SISTEMA, "org.freedesktop.UDisks2")

    def listar(self, _bus, _quien, _ruta, _interfaz, _nombre, _args, invocacion):
        invocacion.return_value(GLib.Variant("(a{oa{sa{sv}}})", ({r: o.props for r, o in self.objetos.items()},)))

    def avisar(self, senal, firma, datos):
        SISTEMA.emit_signal(None, RAIZ_UDISKS, "org.freedesktop.DBus.ObjectManager", senal,
                            GLib.Variant(firma, datos))

    def publicar(self, ruta, interfaces):
        objeto = self.objetos[ruta] = Objeto(SISTEMA, ruta, interfaces, self.al_llamar)
        self.avisar("InterfacesAdded", "(oa{sa{sv}})", (ruta, objeto.props))

    def retirar(self, ruta):
        objeto = self.objetos.pop(ruta)
        objeto.quitar()
        self.avisar("InterfacesRemoved", "(oas)", (ruta, list(objeto.info)))

    def apuntar(self):
        FICHA_DISCOS.write_text(json.dumps(self.discos))

    def enchufar(self, disco, fabricante, modelo, particiones, bus="usb", medio=True):
        unidad = f"{RAIZ_UDISKS}/drives/{disco}"
        self.publicar(unidad, [(udisks("Drive"), {"ConnectionBus": bus, "MediaAvailable": medio, "Vendor": fabricante,
                                                  "Model": modelo, "CanPowerOff": True, "Removable": True,
                                                  "Ejectable": True, "Id": disco})])
        self.discos[disco] = {"modelo": modelo, "particiones": particiones}
        self.apuntar()
        self.bloque(disco, unidad, [(udisks("PartitionTable"), {"Type": "dos"})], {})
        for p in particiones:
            usable = p.get("uso", "filesystem") == "filesystem"
            extra = [(udisks("Partition"), {"Table": f"{RAIZ_UDISKS}/block_devices/{disco}"})]
            if usable:
                extra.append((udisks("Filesystem"), {}))
            self.bloque(p["nombre"], unidad, extra, {
                "IdUsage": p.get("uso", "filesystem"), "IdType": p["tipo"], "IdLabel": p["etiqueta"],
                "IdUUID": p["uuid"], "Size": p["tamano"], "HintIgnore": p.get("ignorar", False)})

    def bloque(self, nombre, unidad, extra, datos):
        ruta = os.fsencode(f"/dev/{nombre}") + b"\0"
        bloque = (udisks("Block"), {"Drive": unidad, "Device": ruta, "PreferredDevice": ruta, **datos})
        # Lo que miran los scripts antes de hablar con udisks: la entrada en /sys y el nodo de bloque.
        for sysfs in ("/sys/class/block", "/sys/block") if "PartitionTable" in extra[0][0].name else ("/sys/class/block",):
            Path(sysfs, nombre).mkdir(exist_ok=True)
        nodo = Path("/dev", nombre)
        nodo.touch()
        subprocess.run(["mount", "--bind", "/dev/gigi-bloque", str(nodo)], check=True)
        self.publicar(f"{RAIZ_UDISKS}/block_devices/{nombre}", [bloque, *extra])

    def tirar(self, disco):
        """Fuera el cable: desaparecen la unidad y sus bloques, montados o no."""
        unidad = f"{RAIZ_UDISKS}/drives/{disco}"
        for ruta, objeto in list(self.objetos.items()):
            bloque = objeto.props.get("org.freedesktop.UDisks2.Block")
            if bloque and bloque["Drive"].unpack() == unidad:
                for montaje in self.montajes(objeto):
                    subprocess.run(["umount", "-l", montaje], check=True)
                nombre = ruta.rsplit("/", 1)[1]
                subprocess.run(["umount", f"/dev/{nombre}"], check=True)
                Path("/dev", nombre).unlink()
                for sysfs in ("/sys/class/block", "/sys/block"):
                    if Path(sysfs, nombre).is_dir():
                        Path(sysfs, nombre).rmdir()
                self.retirar(ruta)
        self.retirar(unidad)
        del self.discos[disco]
        self.apuntar()

    def montajes(self, objeto):
        sistema = objeto.props.get("org.freedesktop.UDisks2.Filesystem")
        return [bytes(m).rstrip(b"\0").decode() for m in sistema["MountPoints"].unpack()] if sistema else []

    def al_llamar(self, objeto, interfaz, nombre, _args):
        if nombre == "Mount":
            if self.montajes(objeto):
                raise RuntimeError("Already mounted")
            dispositivo = f"/dev/{objeto.ruta.rsplit('/', 1)[1]}"
            destino = Path("/run/media/jaula", objeto.props["org.freedesktop.UDisks2.Block"]["IdLabel"].unpack()
                           or objeto.ruta.rsplit("/", 1)[1])
            destino.mkdir(parents=True, exist_ok=True)
            # Un tmpfs con el nombre del dispositivo: /proc/mounts y el espacio libre son de verdad.
            subprocess.run(["mount", "-t", "tmpfs", "-o", "size=64m", dispositivo, str(destino)], check=True)
            objeto.poner(interfaz, MountPoints=[os.fsencode(str(destino)) + b"\0"])
            return GLib.Variant("(s)", (str(destino),))
        if nombre == "Unmount":
            for montaje in self.montajes(objeto):
                subprocess.run(["umount", montaje], check=True, capture_output=True)
            objeto.poner(interfaz, MountPoints=[])
        elif nombre == "Repair":
            return GLib.Variant("(b)", (self.reparado,))
        elif nombre == "PowerOff":
            disco = objeto.ruta.rsplit("/", 1)[1]
            GLib.idle_add(lambda: self.tirar(disco) and False)  # después de contestar, como udisks
        else:
            raise RuntimeError(f"método no simulado: {nombre}")


# ── MPRIS ────────────────────────────────────────────────────────────────────
NOMBRE_SPOTIFY = "org.mpris.MediaPlayer2.spotify"
REPRODUCTOR = "org.mpris.MediaPlayer2.Player"


class Spotify:
    def __init__(self):
        self.objeto = None

    def abrir(self):
        base, reproductor = Gio.DBusNodeInfo.new_for_xml(MPRIS).interfaces
        self.objeto = Objeto(SESION, "/org/mpris/MediaPlayer2", [
            (base, {"Identity": "Spotify", "DesktopEntry": "spotify", "CanRaise": True}),
            (reproductor, {"PlaybackStatus": "Stopped", "Rate": 1.0, "MinimumRate": 1.0, "MaximumRate": 1.0,
                           "Volume": 1.0, "CanGoNext": True, "CanGoPrevious": True, "CanPlay": True,
                           "CanPause": True, "CanControl": True}),
        ], self.al_llamar)
        poseer(SESION, NOMBRE_SPOTIFY)

    def poner(self, estado=None, titulo=None, artista="", arte="", pista=""):
        if not self.objeto:
            self.abrir()
        cambios = {}
        if titulo is not None:
            datos = {"mpris:trackid": GLib.Variant("s", pista), "xesam:title": GLib.Variant("s", titulo),
                     "xesam:artist": GLib.Variant("as", [artista] if artista else []),
                     "mpris:artUrl": GLib.Variant("s", arte), "mpris:length": GLib.Variant("x", 180_000_000)}
            cambios["Metadata"] = datos
        if estado:
            cambios["PlaybackStatus"] = estado
        self.objeto.poner(REPRODUCTOR, **cambios)

    def cerrar(self):
        if not self.objeto:
            return
        SESION.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ReleaseName",
                         GLib.Variant("(s)", (NOMBRE_SPOTIFY,)), None, 0, -1, None)
        self.objeto.quitar()
        self.objeto = None

    def al_llamar(self, objeto, _interfaz, nombre, _args):
        if nombre == "PlayPause":
            sonando = objeto.props[REPRODUCTOR]["PlaybackStatus"].unpack() == "Playing"
            objeto.poner(REPRODUCTOR, PlaybackStatus="Paused" if sonando else "Playing")


def servir():
    energia, discos, spotify = Energia(), Discos(), Spotify()
    ordenes = {
        "bateria": energia.poner,
        "enchufar": discos.enchufar,
        "tirar": discos.tirar,
        "reparacion": lambda bien: setattr(discos, "reparado", bien),
        "montados": lambda: [m for o in discos.objetos.values() for m in discos.montajes(o)],
        "spotify": spotify.poner,
        "cerrar_spotify": spotify.cerrar,
        "llamadas": lambda: LLAMADAS,
        "olvidar": LLAMADAS.clear,
    }
    bucle = GLib.MainLoop()

    def atender(*_):
        linea = sys.stdin.readline()
        if not linea:
            bucle.quit()
            return False
        try:
            datos = json.loads(linea)
            respuesta = {"valor": ordenes[datos.pop("orden")](**datos)}
        except Exception as error:
            respuesta = {"error": f"{type(error).__name__}: {error}"}
        print(json.dumps(respuesta), flush=True)
        return True

    GLib.io_add_watch(sys.stdin.fileno(), GLib.PRIORITY_DEFAULT, GLib.IOCondition.IN | GLib.IOCondition.HUP, atender)
    print(json.dumps({"valor": "listo"}), flush=True)
    bucle.run()


if __name__ == "__main__":
    servir()
