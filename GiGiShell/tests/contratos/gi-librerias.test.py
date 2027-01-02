"""Las librerías GObject que importa `ags/` cargan y aún tienen lo que el código usa.

Se pregunta con `gjs`, el mismo intérprete que usa AGS: solo se cargan typelibs, sin iniciar GTK, sin
crear objetos de servicio y sin pantalla. Un paquete Astal o GTK actualizado que quite una versión,
un tipo, una señal o una propiedad sale aquí antes de que la barra deje de arrancar."""

import json
import os
import re
import tempfile
import unittest
from pathlib import Path

from comun import RAIZ, correr, exigir, rompe, sin_comentarios_ts

# Lo que `ags/gtk4` trae implícito (lo decide AGS, no hay import `gi://` en el repo).
IMPLICITAS = {"Gtk": "4.0", "Gdk": "4.0", "Astal": "4.0"}

# Señales, propiedades y métodos que se usan sobre objetos de servicio: no se ven en `Espacio.Miembro`.
# clase: (señales, propiedades, métodos, fichero que lo usa)
OBJETOS = {
    "AstalHyprland.Hyprland": (
        ["event", "client-added", "client-removed", "client-moved"],
        ["clients", "workspaces", "monitors", "focused-client", "focused-workspace", "focused-monitor"],
        ["get_clients", "get_monitors", "get_workspaces", "get_focused_monitor", "get_focused_workspace",
         "get_monitor_by_name"],
        "ags/servicios/escritorios/controlador.ts, ags/servicios/juegos/registro.ts"),
    "AstalHyprland.Client": (
        [], ["address", "class", "initial-class", "title", "initial-title", "pid", "floating", "xwayland",
             "monitor", "workspace"], [], "ags/servicios/juegos/, ags/servicios/multimedia/mediaClient.ts"),
    "AstalHyprland.Monitor": ([], ["id", "name", "active-workspace"], [], "ags/servicios/escritorios/"),
    "AstalWp.Wp": ([], ["audio"], [], "ags/modulos/osd/"),
    "AstalWp.Audio": (
        ["speaker-added", "microphone-added", "stream-added", "stream-removed"],
        ["speakers", "microphones", "recorders", "streams", "default-speaker", "default-microphone"],
        ["get_speakers", "get_microphones", "get_streams", "get_default_speaker"],
        "ags/servicios/multimedia/, ags/modulos/ajustes-rapidos/QsAudioMenu.tsx"),
    "AstalWp.Endpoint": ([], ["volume", "mute", "description", "name", "serial", "id", "route", "routes", "device"],
                         ["get_pw_property"], "ags/servicios/multimedia/, ags/modulos/ajustes-rapidos/"),
    "AstalNotifd.Notifd": (["notified", "resolved"], ["dont-disturb", "notifications"], [],
                           "ags/modulos/notificaciones/"),
    "AstalNotifd.Notification": (
        [], ["id", "app-name", "app-icon", "summary", "body", "image", "actions", "urgency",
             "expire-timeout", "time"], [], "ags/modulos/notificaciones/"),
    "AstalNetwork.Network": ([], ["wifi", "wired", "connectivity", "client", "primary"], [],
                             "ags/servicios/red/"),
    "AstalNetwork.Wifi": ([], ["enabled", "access-points", "active-access-point", "device"],
                          ["get_access_points"], "ags/servicios/red/estadoWifi.ts"),
    "AstalNetwork.AccessPoint": ([], ["ssid", "strength", "flags", "wpa-flags", "rsn-flags"], [],
                                 "ags/modulos/ajustes-rapidos/QsWifiMenu.tsx"),
    "AstalNetwork.Wired": ([], ["state"], [], "ags/modulos/barra/"),
    "NM.Client": ([], [], ["get_devices", "get_connections", "get_primary_connection"], "ags/servicios/red/"),
    "NM.Device": ([], [], ["get_device_type", "get_iface", "get_state", "get_active_connection"],
                  "ags/servicios/red/"),
    "NM.DeviceWifi": ([], [], ["get_active_access_point"], "ags/servicios/red/"),
    "NM.DeviceEthernet": ([], [], ["get_speed"], "ags/servicios/red/"),
    "NM.AccessPoint": ([], [], ["get_ssid", "get_strength"], "ags/servicios/red/"),
    "NM.Connection": ([], [], ["get_setting_wireless", "get_setting_wireless_security", "get_uuid"],
                      "ags/servicios/red/"),
    "AstalBattery.Device": ([], ["percentage", "charging", "is-present", "time-to-empty", "time-to-full",
                                 "state", "energy-rate", "native-path"], [],
                            "ags/servicios/energia/fuenteBateria.ts"),
    "AstalBluetooth.Bluetooth": (["adapter-added", "adapter-removed", "device-added", "device-removed"],
                                 ["adapter", "devices", "is-powered"], ["get_devices"], "ags/servicios/bluetooth/"),
    "AstalBluetooth.Adapter": ([], ["discovering"], ["start_discovery"], "ags/servicios/bluetooth/"),
    "AstalBluetooth.Device": ([], ["address", "alias", "name", "paired", "connected"], [],
                              "ags/modulos/ajustes-rapidos/QsTiles.tsx, ags/modulos/ajustes-rapidos/QsBluetoothMenu.tsx"),
    "AstalMpris.Mpris": (["player-added", "player-closed"], ["players"], [], "ags/servicios/multimedia/mpris.ts"),
    "AstalMpris.Player": ([], ["bus-name", "title", "artist", "identity", "entry", "length", "position",
                               "playback-status", "can-play", "can-pause", "can-seek", "cover-art",
                               "art-url", "trackid"], ["play_pause", "get_meta"], "ags/servicios/multimedia/"),
    "AstalTray.Tray": (["item-added"], ["items"], ["get_items", "get_item"], "ags/modulos/barra/bandeja/"),
    "AstalTray.TrayItem": ([], ["id", "title", "icon-name", "gicon", "menu-model", "action-group", "status"],
                           ["about_to_show"], "ags/modulos/barra/bandeja/"),
}

SONDA = """
import GObject from "gi://GObject"
const datos = JSON.parse(ARGV[0])
const faltan = []
const espacios = {}
for (const [nombre, version] of Object.entries(datos.librerias)) {
  try { espacios[nombre] = (await import(`gi://${nombre}${version ? `?version=${version}` : ""}`)).default }
  catch (e) { faltan.push(["libreria", nombre, `${nombre} ${version ?? ""}: ${e.message}`]) }
}
for (const [nombre, miembro, valor] of datos.miembros) {
  const espacio = espacios[nombre]
  if (!espacio) continue
  const tipo = espacio[miembro]
  if (tipo === undefined) faltan.push(["miembro", `${nombre}.${miembro}`, ""])
  else if (valor && tipo[valor] === undefined) faltan.push(["miembro", `${nombre}.${miembro}.${valor}`, ""])
}
for (const [clase, [senales, propiedades, metodos]] of Object.entries(datos.objetos)) {
  const [nombre, miembro] = clase.split(".")
  const tipo = espacios[nombre]?.[miembro]
  if (!tipo) { faltan.push(["objeto", clase, "no existe la clase"]); continue }
  for (const s of senales) if (!GObject.signal_lookup(s, tipo)) faltan.push(["objeto", clase, `señal ${s}`])
  for (const p of propiedades)
    if (!GObject.Object.find_property.call(tipo, p)) faltan.push(["objeto", clase, `propiedad ${p}`])
  for (const m of metodos)
    if (typeof tipo.prototype[m] !== "function") faltan.push(["objeto", clase, `método ${m}()`])
}
print(JSON.stringify(faltan))
"""


def usos():
    """(librerías {nombre: versión}, {(nombre, miembro, valor): ficheros}) que aparecen en ags/."""
    librerias, miembros = dict(IMPLICITAS), {}
    fuentes = [f for patron in ("**/*.ts", "**/*.tsx") for f in sorted((RAIZ / "ags").glob(patron))
               if "@girs" not in f.parts]
    textos = {f: sin_comentarios_ts(f.read_text()) for f in fuentes}
    for texto in textos.values():
        for nombre, version in re.findall(r"""from\s+["']gi://(\w+)(?:\?version=([\d.]+))?["']""", texto):
            librerias[nombre] = version or librerias.get(nombre)
    for f, texto in textos.items():
        locales = set(re.findall(r"""import\s+(\w+)\s+from\s+["']gi://""", texto))
        for bloque in re.findall(r"""import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']ags/gtk4["']""", texto):
            locales |= {n.strip().removeprefix("type ") for n in bloque.split(",")}
        locales &= set(librerias)
        if not locales:
            continue
        patron = r"(?<![\w.])(%s)\.([A-Za-z]\w*)(?:\.([A-Z][A-Z0-9_]+)\b)?" % "|".join(locales)
        for uso in re.findall(patron, texto):
            miembros.setdefault(uso, set()).add(str(f.relative_to(RAIZ)))
    return librerias, miembros


class Librerias(unittest.TestCase):
    def test_cargan_y_tienen_lo_que_se_usa(self):
        exigir("gjs", "ags")
        librerias, miembros = usos()
        self.assertGreater(len(miembros), 150, "la extracción de `Espacio.Miembro` dejó de encontrar nada")
        datos = {"librerias": librerias, "miembros": sorted(miembros),
                 "objetos": {c: v[:3] for c, v in OBJETOS.items()}}
        with tempfile.TemporaryDirectory() as tmp:
            sonda = Path(tmp, "sonda.mjs")
            sonda.write_text(SONDA)
            sin_pantalla = {"HOME": tmp, "XDG_CACHE_HOME": tmp, "DISPLAY": "", "WAYLAND_DISPLAY": "",
                            "HYPRLAND_INSTANCE_SIGNATURE": "", "LC_ALL": "C.UTF-8"}
            r = correr("gjs", "-m", str(sonda), json.dumps(datos), entorno=sin_pantalla, limite=60)
        self.assertEqual(r.returncode, 0, r.stderr[-1500:])
        faltan = []
        for tipo, que, detalle in json.loads(r.stdout.strip().splitlines()[-1]):
            if tipo == "libreria":
                donde = f"ags/ (import gi://{que})"
            elif tipo == "objeto":
                donde = OBJETOS[que][3]
            else:
                partes = que.split(".")
                donde = ", ".join(sorted(next(v for k, v in miembros.items() if k[:2] == tuple(partes[:2])))[:3])
            faltan.append(f"{que} {detalle}  — {rompe(donde)}")
        self.assertFalse(faltan, "Las librerías instaladas ya no traen:\n" + "\n".join(faltan))


if __name__ == "__main__":
    unittest.main()
