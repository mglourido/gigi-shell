// La lista del panel: monta la vista que toca (plana o agrupada), crece por tramos al acercarse al
// final y se desmonta un segundo después de ocultarse, sin dejar temporizadores.
import assert from "node:assert/strict"
import test from "node:test"
import { universal, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { desmontar, deTipo } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const lista = estado([] as any[])
const agrupar = estado(false)
const conflicto = estado(null as any)

const ajuste = {
  value: 0, upper: 100, page: 500, senales: new Map<string, () => void>(), bajas: 0,
  get_value() { return this.value }, get_upper() { return this.upper }, get_page_size() { return this.page },
  set_value(v: number) { this.value = v },
  connect(s: string, f: () => void) { this.senales.set(s, f); return this.senales.size },
  disconnect() { this.bajas++ },
}
// Un ScrolledWindow con ajuste desde que se construye: el componente lo lee en su `$`.
function Desplazable({ children, $, ...props }: any) {
  const w = widget("Gtk.ScrolledWindow", props)
  w.get_vadjustment = () => ajuste
  w.add_tick_callback = (f: () => unknown) => { while (f() === true); return 1 }
  w.remove_tick_callback = () => {}
  for (const h of [children].flat()) if (h) w.append(h)
  $?.(w)
  return w
}

let m: any
if (!sinAgs) {
  const vista = (nombre: string) => ({ default: (p: any) => widget(nombre, p) })
  const dobles = {
    "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => p === "ScrolledWindow" ? Desplazable : Reflect.get(t, p) }) },
    "ags/modulos/notificaciones/store": { notifications: lista, groupByApp: agrupar },
    "ags/modulos/notificaciones/daemon/comprobacion": { notifDaemonConflict: conflicto },
    "ags/modulos/notificaciones/daemon/BannerConflicto": { default: () => widget("conflicto") },
    "ags/componentes/EmptyState": { default: (p: any) => widget("vacio", p) },
    "ags/modulos/notificaciones/panel/ListaPlana": vista("plana"),
    "ags/modulos/notificaciones/panel/ListaAgrupada": vista("agrupada"),
  }
  m = await cargarTsx("ags/modulos/notificaciones/panel/ListaPanel.tsx", { dobles })
}

test("vista, crecimiento al desplazar, vacío, conflicto y desmontaje diferido", { skip: sinAgs }, () => {
  relojes.clear()
  const rendered = estado(true)
  lista.poner(Array.from({ length: 50 }, (_, i) => ({ id: i, appName: `app${i % 3}` })))
  const v = m.default({ rendered })
  const limite = () => valor(deTipo(v, "plana")[0].props.limite) as number
  assert.equal(limite(), 20)

  ajuste.senales.get("changed")!()
  for (let i = 0; i < 5; i++) vencer()
  assert.equal(limite(), 50, "si no llena la altura, crece hasta el total")

  agrupar.poner(true)
  assert.equal(deTipo(v, "plana").length, 0)
  assert.equal(deTipo(v, "agrupada").length, 1)
  agrupar.poner(false)
  ajuste.upper = 5000
  ajuste.value = 0
  lista.poner(Array.from({ length: 90 }, (_, i) => ({ id: i, appName: "x" })))
  ajuste.senales.get("value-changed")!()
  vencer()
  assert.equal(limite(), 50, "lejos del final no crece")
  ajuste.value = 4300
  ajuste.senales.get("value-changed")!()
  vencer()
  assert.equal(limite(), 70)

  rendered.poner(false)
  assert.equal(deTipo(v, "plana").length, 1, "se desmonta con retraso")
  vencer()
  assert.equal(deTipo(v, "plana").length, 0)
  rendered.poner(true)
  assert.equal(deTipo(v, "plana").length, 1)

  lista.poner([])
  assert.equal(valor(deTipo(v, "vacio")[0].props.visible), true)
  conflicto.poner({ otro: "x" })
  assert.equal(valor(deTipo(v, "vacio")[0].props.visible), false)
  assert.equal(deTipo(v, "conflicto").length, 1)
  conflicto.poner(null)
  rendered.poner(false)
  desmontar()
  assert.equal(relojes.size, 0)
  assert.equal(ajuste.bajas, 2, "suelta las dos señales del ajuste")
})
