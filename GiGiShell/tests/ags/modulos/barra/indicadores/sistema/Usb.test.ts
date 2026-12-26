// Menú USB de la barra: a qué dispositivo apunta cada fila (montar, abrir, reparar y expulsar actúan
// sobre discos) y que el modelo no se rehaga sin cambios, que cerraría el submenú bajo el cursor.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"

const sucios = new Set<string>()
const hecho: string[] = []

class Menu {
  items: any[] = []
  vaciados = 0
  remove_all() { this.items = []; this.vaciados++ }
  append_item(i: any) { this.items.push(i) }
  append_section(_l: unknown, m: Menu) { this.items.push(m) }
  append_submenu(label: string, m: Menu) { this.items.push({ label, m }) }
}
const Gio = {
  Menu,
  MenuItem: {
    new: (label: string) => ({
      label, accion: null as null | [string, string],
      set_action_and_target_value(a: string, v: string) { this.accion = [a, v] },
    }),
  },
  SimpleAction: class {
    nombre: string
    activar: any
    constructor(o: { name: string }) { this.nombre = o.name }
    connect(_s: string, fn: any) { this.activar = fn }
  },
}

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/sistema/Usb.tsx", {
  exportar: ["planificar", "crearRellenoMenu", "accion"],
  dobles: {
    "gi://Gio": { default: Gio },
    "ags/estado/shell": {},
    "ags/servicios/usb/udisks": { volumenSucio: (uuid: string) => sucios.has(uuid) },
    "ags/servicios/usb/acciones": {},
    "ags/modulos/barra/componentes/anclaBarra": {},
    "ags/modulos/barra/componentes/indicadorCapsula": {},
    "ags/modulos/barra/componentes/tituloBarra": {},
    "ags/modulos/barra/componentes/controlPopoverAnclado": {},
  },
})
if (!sinAgs) {
  const { GLib } = await import("../../../../_tsx.ts")
  GLib.Variant = { new_string: (s: string) => s }
}

const volumen = (dispositivo: string, extra: object = {}) =>
  ({ dispositivo, etiqueta: "", tipo: "vfat", uuid: dispositivo, tamano: 1e9, montaje: null, ...extra })
const llave = (volumenes: object[]) => ({ id: "/u/1", nombre: "Llave inventada", disco: "sdz", volumenes })
/** [acción, argumento] de cada fila, por secciones. */
const acciones = (plan: any) => plan.secciones.map((s: any[]) => s.map(([, a, arg]) => [a, arg]))

test("sin montar, la fila del volumen lo monta; montado es solo un dato", { skip: sinAgs }, () => {
  const [plan] = m.planificar([llave([volumen("/dev/sdz1")])], new Map())
  assert.equal(plan.nombre, "Llave inventada")
  assert.deepEqual(acciones(plan), [[["montar", "sdz1"], ["abrir", "sdz1"]], [["expulsar", "sdz"]]])
  const [montado] = m.planificar([llave([volumen("/dev/sdz1", { montaje: "/media/x" })])], new Map())
  assert.deepEqual(acciones(montado)[0][0], [null, "sdz1"])
})

test("reparar solo sale en un volumen marcado sucio, y recibe la ruta completa del dispositivo", { skip: sinAgs }, () => {
  sucios.add("/dev/sdz2")
  const [plan] = m.planificar([llave([volumen("/dev/sdz1", { etiqueta: "FOTOS" }), volumen("/dev/sdz2")])], new Map())
  assert.deepEqual(plan.secciones.map((s: any[]) => s.slice(1).map((f) => f[0])),
    [["Abrir FOTOS"], ["Abrir sdz2", "Reparar sdz2"], []])
  assert.deepEqual(acciones(plan)[1][2], ["reparar", "/dev/sdz2"])
  assert.deepEqual(plan.secciones.at(-1), [["Expulsar", "expulsar", "sdz"]])
  sucios.clear()
})

test("el menú se rellena con las acciones del grupo y no se rehace si nada cambia", { skip: sinAgs }, () => {
  const menu = new Menu()
  const rellenar = m.crearRellenoMenu(menu)
  const lista = [llave([volumen("/dev/sdz1", { montaje: "/media/x" })])]
  assert.equal(rellenar(lista, new Map()), true)
  assert.equal(rellenar(lista, new Map()), false)
  assert.equal(menu.vaciados, 1)

  const [dato, abrir] = menu.items[0].m.items[0].items
  assert.equal(dato.accion, null, "sin acción GTK la pinta como dato")
  assert.deepEqual(abrir.accion, ["usb.abrir", "sdz1"])

  assert.equal(rellenar(lista, new Map([["/media/x", { libre: 5e8, total: 1e9 }]])), true)
  assert.notEqual(menu.items[0].m.items[0].items[0].label, dato.label)
})

test("una acción sin argumento no hace nada", { skip: sinAgs }, () => {
  const a = m.accion("expulsar", (x: string) => { hecho.push(x) })
  assert.equal(a.nombre, "expulsar")
  a.activar(a, null)
  a.activar(a, { unpack: () => "" })
  a.activar(a, { unpack: () => "sdz" })
  assert.deepEqual(hecho, ["sdz"])
})
