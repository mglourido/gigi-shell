"""Lo que Orion le pide a GTK, GDK y Gio sobre OBJETOS (señales y métodos), y lo que GDK devuelve
por las teclas que interpreta.

`gi-librerias` ya vigila `Espacio.Miembro`; esto es lo que no se ve así y que los tests de interfaz
sustituyen por dobles. Con `gjs`, sin pantalla y sin crear widgets."""

import json
import re
import tempfile
import unittest
from pathlib import Path

from comun import correr, exigir, leer, rompe

ORION = "ags/modulos/orion"

# clase: (señales, métodos, fichero que lo usa)
OBJETOS = {
    "Gtk.Widget": (
        ["map", "unmap", "destroy", "unrealize"],
        ["add_controller", "add_tick_callback", "remove_tick_callback", "compute_bounds", "pick",
         "get_parent", "get_first_child", "get_next_sibling", "get_ancestor", "get_root", "get_mapped",
         "grab_focus", "set_cursor_from_name", "set_css_classes", "add_css_class", "remove_css_class",
         "queue_draw", "queue_resize", "set_can_target", "set_overflow", "set_layout_manager"],
        "Orion.tsx y components/"),
    "Gtk.Window": ([], ["is_active"], "components/shell/SearchBar.tsx"),
    "Gtk.Entry": (["changed", "activate"],
                  ["grab_focus_without_selecting", "set_position", "set_text", "get_text", "select_region"],
                  "components/shell/SearchBar.tsx, components/sections/rice/"),
    "Gtk.Box": ([], ["append", "prepend", "remove", "reorder_child_after", "insert_child_after"],
                "components/"),
    "Gtk.FlowBox": ([], ["append", "insert", "remove", "get_child_at_index", "invalidate_sort",
                         "set_sort_func"], "components/shared/gtkUtils.ts, components/sections/"),
    "Gtk.Overlay": (["get-child-position"], ["add_overlay", "set_child", "set_clip_overlay"],
                    "components/shell/SectionIndex.tsx, components/sections/home/"),
    "Gtk.Stack": ([], ["add_named", "set_visible_child_name", "set_transition_type",
                       "set_transition_duration", "set_vhomogeneous"], "components/sections/"),
    "Gtk.ScrolledWindow": ([], ["get_vadjustment", "get_hadjustment", "set_policy",
                                "set_max_content_height", "set_propagate_natural_height"],
                           "components/shell/"),
    "Gtk.Popover": ([], ["set_parent", "set_pointing_to", "popup", "popdown"], "components/sections/"),
    "Gtk.Button": (["clicked"], [], "components/"),
    "Gtk.DrawingArea": ([], ["set_draw_func", "set_content_height"],
                        "components/shell/CornerCurve.tsx, components/sections/home/"),
    "Gtk.Scale": (["value-changed"], ["set_value", "get_value", "add_mark", "set_range", "set_increments"],
                  "components/sections/rice/FichaAjustes.ts, components/sections/home/"),
    "Gtk.GestureClick": (["pressed", "released"], ["set_button"], "components/"),
    "Gtk.EventControllerKey": (["key-pressed"], ["set_propagation_phase", "get_widget"], "Orion.tsx"),
    "Gtk.EventControllerMotion": (["enter", "motion", "leave"], [], "components/"),
    "Gtk.EventControllerScroll": (["scroll", "scroll-begin"], ["get_unit", "get_current_event"],
                                  "components/sections/home/"),
    "Gtk.EventControllerLegacy": (["event"], [], "components/sections/home/"),
    "Gtk.DragSource": (["prepare", "drag-begin", "drag-end"], ["set_icon", "set_actions"],
                       "components/sections/home/favoritosFlow.tsx"),
    "Gtk.DropTarget": (["drop", "motion"], ["set_gtypes"], "components/sections/home/favoritosFlow.tsx"),
    "Gdk.ContentProvider": ([], ["get_value"], "components/sections/home/favoritosFlow.tsx"),
    "Gio.AppInfo": ([], ["get_id", "get_name", "get_description", "get_icon", "get_commandline",
                         "get_executable", "get_categories", "get_filename", "should_show"],
                    "data/appsInfo.ts, search/handlers/apps.ts, AppsSection.tsx"),
    "Gio.AppInfoMonitor": (["changed"], [], "data/appsInfo.ts"),
    "Gio.FileMonitor": (["changed"], ["cancel"], "servicios/escritorios/keybinds.ts, components/sections/RiceSection.tsx"),
}
# Implementan la interfaz: los métodos viven en el prototipo de estas clases.
CONCRETAS = {"Gio.AppInfo": "GioUnix.DesktopAppInfo", "Gdk.ContentProvider": "Gdk.ContentProvider"}

# Lo que dan las teclas: `Orion.tsx` escribe en el buscador lo que sea imprimible (>= 0x20 y no 127).
TECLAS = {"a": 97, "ntilde": 241, "space": 32, "KP_5": 53, "Escape": 27, "Tab": 9, "Return": 13,
          "BackSpace": 8, "Delete": 127, "KP_Delete": 0, "KP_Enter": 0, "Up": 0, "Down": 0, "Left": 0,
          "Right": 0, "Home": 0, "F1": 0, "Shift_L": 0, "Menu": 0, "dead_acute": 0, "ISO_Left_Tab": 0}

SONDA = """
import GObject from "gi://GObject"
import Gtk from "gi://Gtk?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import Gio from "gi://Gio"
import GioUnix from "gi://GioUnix"
const datos = JSON.parse(ARGV[0])
const espacios = { Gtk, Gdk, Gio, GioUnix }
const clase = (n) => { const [e, m] = n.split("."); return espacios[e][m] }
const faltan = []
for (const [nombre, [senales, metodos]] of Object.entries(datos.objetos)) {
  const tipo = clase(nombre)
  if (!tipo) { faltan.push([nombre, "no existe la clase"]); continue }
  for (const s of senales) if (!GObject.signal_lookup(s, tipo)) faltan.push([nombre, `señal ${s}`])
  const proto = clase(datos.concretas[nombre] ?? nombre).prototype
  for (const m of metodos)
    if (typeof proto[m] !== "function" && typeof tipo.prototype[m] !== "function")
      faltan.push([nombre, `método ${m}()`])
}
// El explorador de rutas: atributos que pide al listar y errores que distingue (`data/rutas.ts`).
const listar = (ruta) => {
  const en = Gio.File.new_for_path(ruta).enumerate_children(datos.atributos, Gio.FileQueryInfoFlags.NONE, null)
  const r = {}
  for (let i; (i = en.next_file(null));)
    r[i.get_name()] = [i.get_file_type() === Gio.FileType.DIRECTORY,
      (i.get_attribute_uint32("unix::mode") & 0o111) !== 0, Number(i.get_attribute_uint64("time::modified")) > 0]
  return r
}
const error = (ruta) => {
  try { listar(ruta) } catch (e) {
    return ["NOT_FOUND", "NOT_DIRECTORY", "PERMISSION_DENIED"].find((n) => e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum[n]))
  }
  return null
}
const permisos = Gio.File.new_for_path(`${datos.carpeta}/programa`)
  .query_info("access::can-rename,access::can-trash", Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
const disco = {
  listado: listar(datos.carpeta),
  errores: [error(`${datos.carpeta}/no-hay`), error(`${datos.carpeta}/programa`)],
  permisos: ["access::can-rename", "access::can-trash"].map((a) => permisos.has_attribute(a)),
}
const teclas = Object.fromEntries(datos.teclas.map((n) =>
  [n, Gdk[`KEY_${n}`] === undefined ? null : Gdk.keyval_to_unicode(Gdk[`KEY_${n}`])]))
print(JSON.stringify({ faltan, teclas, disco }))
"""


class Orion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        exigir("gjs")
        datos = {"objetos": {c: v[:2] for c, v in OBJETOS.items()}, "concretas": CONCRETAS,
                 "teclas": list(TECLAS)}
        atributos = re.search(r'ATRIBUTOS =\s*((?:\s*"[^"]*"\s*\+?)+)', leer(f"{ORION}/data/rutas.ts"))
        datos["atributos"] = "".join(re.findall(r'"([^"]*)"', atributos.group(1)))
        with tempfile.TemporaryDirectory() as tmp:
            carpeta = Path(tmp, "carpeta")
            (carpeta / "sub").mkdir(parents=True)
            (carpeta / "programa").write_text("")
            (carpeta / "programa").chmod(0o755)
            datos["carpeta"] = str(carpeta)
            sonda = Path(tmp, "sonda.mjs")
            sonda.write_text(SONDA)
            sin_pantalla = {"HOME": tmp, "XDG_CACHE_HOME": tmp, "DISPLAY": "", "WAYLAND_DISPLAY": "",
                            "LC_ALL": "C.UTF-8"}
            r = correr("gjs", "-m", str(sonda), json.dumps(datos), entorno=sin_pantalla, limite=60)
        if r.returncode != 0:
            if "Typelib file for namespace" in r.stderr:
                raise unittest.SkipTest("sin GTK4 para gjs")
            raise AssertionError(r.stderr[-1500:])
        cls.visto = json.loads(r.stdout.strip().splitlines()[-1])

    def test_senales_y_metodos_de_los_objetos(self):
        faltan = [f"{c}: {que}  — {rompe(f'{ORION}/{OBJETOS[c][2]}')}" for c, que in self.visto["faltan"]]
        self.assertFalse(faltan, "GTK/Gio instalados ya no traen:\n" + "\n".join(faltan))

    def test_listar_carpetas_y_permisos_como_el_explorador(self):
        self.assertEqual(self.visto["disco"], {
            "listado": {"sub": [True, True, True], "programa": [False, True, True]},
            "errores": ["NOT_FOUND", "NOT_DIRECTORY"],
            "permisos": [True, True],
        }, rompe(f"{ORION}/data/rutas.ts"))

    def test_que_caracter_da_cada_tecla(self):
        self.assertEqual(self.visto["teclas"], TECLAS, rompe(f"{ORION}/Orion.tsx"))


if __name__ == "__main__":
    unittest.main()
