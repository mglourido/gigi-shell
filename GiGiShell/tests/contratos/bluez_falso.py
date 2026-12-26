"""BlueZ falso para `bluetooth-astal.test.py`: publica un adaptador en el bus de $DBUS_SYSTEM_BUS_ADDRESS
(siempre uno privado) y cambia su estado cuando se le pide con prueba.Control.Hacer(paso). No es un test."""
import os, sys
from gi.repository import Gio, GLib

RUTA = "/org/bluez/hci0"
XML = """<node>
 <interface name="org.freedesktop.DBus.ObjectManager">
  <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
  <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
  <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal>
 </interface>
 <interface name="org.bluez.Adapter1">
  <property name="Address" type="s" access="read"/><property name="Name" type="s" access="read"/>
  <property name="Alias" type="s" access="read"/><property name="Class" type="u" access="read"/>
  <property name="Powered" type="b" access="read"/><property name="PowerState" type="s" access="read"/>
  <property name="Discoverable" type="b" access="read"/><property name="DiscoverableTimeout" type="u" access="read"/>
  <property name="Pairable" type="b" access="read"/><property name="PairableTimeout" type="u" access="read"/>
  <property name="Discovering" type="b" access="read"/><property name="UUIDs" type="as" access="read"/>
  <property name="Modalias" type="s" access="read"/><property name="Roles" type="as" access="read"/>
 </interface>
 <interface name="prueba.Control"><method name="Hacer"><arg type="s" direction="in"/></method></interface>
</node>"""
INFO = {i.name: i for i in Gio.DBusNodeInfo.new_for_xml(XML).interfaces}
con = Gio.bus_get_sync(Gio.BusType.SYSTEM)
estado = {"presente": True, "Powered": True, "PowerState": "on"}
registro = [None]

def props():
    v = GLib.Variant
    return {"Address": v("s", "00:11:22:33:44:55"), "Name": v("s", "falso"), "Alias": v("s", "falso"),
            "Class": v("u", 0), "Powered": v("b", estado["Powered"]), "PowerState": v("s", estado["PowerState"]),
            "Discoverable": v("b", False), "DiscoverableTimeout": v("u", 0), "Pairable": v("b", True),
            "PairableTimeout": v("u", 0), "Discovering": v("b", False), "UUIDs": v("as", []),
            "Modalias": v("s", ""), "Roles": v("as", [])}

def registrar():
    registro[0] = con.register_object(RUTA, INFO["org.bluez.Adapter1"], None, lambda c, s, o, i, n: props()[n], None)

def alta(powered):
    estado.update(presente=True, Powered=powered, PowerState="on" if powered else "off")
    registrar()
    con.emit_signal(None, "/", "org.freedesktop.DBus.ObjectManager", "InterfacesAdded",
                    GLib.Variant("(oa{sa{sv}})", (RUTA, {"org.bluez.Adapter1": props()})))

def baja():
    estado["presente"] = False
    con.unregister_object(registro[0])
    con.emit_signal(None, "/", "org.freedesktop.DBus.ObjectManager", "InterfacesRemoved",
                    GLib.Variant("(oas)", (RUTA, ["org.bluez.Adapter1"])))

def cambiar(**c):
    estado.update(c)
    con.emit_signal(None, RUTA, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                    GLib.Variant("(sa{sv}as)", ("org.bluez.Adapter1", {k: props()[k] for k in c}, [])))

def pedir_nombre():
    con.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "RequestName",
                  GLib.Variant("(su)", ("org.bluez", 0)), None, 0, -1, None)

def soltar_nombre():
    con.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ReleaseName",
                  GLib.Variant("(s)", ("org.bluez",)), None, 0, -1, None)

def hacer(paso):
    if paso == "apagar":
        cambiar(PowerState="on-disabling"); cambiar(Powered=False, PowerState="off")
    elif paso == "encender":
        cambiar(PowerState="off-enabling"); cambiar(Powered=True, PowerState="on")
    elif paso == "bloquear": cambiar(Powered=False, PowerState="off-blocked")
    elif paso == "cuelgue": cambiar(Powered=False); baja()
    elif paso == "baja": baja()
    elif paso == "alta-apagado": alta(False)
    elif paso == "alta-encendido": alta(True)
    elif paso == "reinicio-apagado":
        soltar_nombre(); estado.update(Powered=False, PowerState="off"); pedir_nombre()
    elif paso == "reinicio-encendido":
        soltar_nombre(); estado.update(Powered=True, PowerState="on"); pedir_nombre()
    elif paso == "parar": soltar_nombre(); estado["presente"] = False
    elif paso == "arrancar-encendido":
        estado.update(presente=True, Powered=True, PowerState="on"); pedir_nombre()

def llamada(c, emisor, ruta, iface, metodo, args, inv):
    if metodo == "GetManagedObjects":
        objetos = {RUTA: {"org.bluez.Adapter1": props()}} if estado["presente"] else {}
        inv.return_value(GLib.Variant("(a{oa{sa{sv}}})", (objetos,)))
    else:
        hacer(args.unpack()[0])
        inv.return_value(None)

con.register_object("/", INFO["org.freedesktop.DBus.ObjectManager"], llamada, None, None)
con.register_object("/prueba", INFO["prueba.Control"], llamada, None, None)
registrar()
Gio.bus_own_name_on_connection(con, "prueba.control", 0, None, None)
pedir_nombre()
print("listo", flush=True)
GLib.MainLoop().run()
