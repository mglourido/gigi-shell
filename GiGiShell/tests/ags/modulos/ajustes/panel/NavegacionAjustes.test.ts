// La navegación de Ajustes: cada destino se puede pulsar y los grupos se despliegan.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, universal, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { desmontar, sinRestos } from "../../_dobles.ts"
import { estado } from "../_comunes.ts"

const visible = estado(true)
const destino = (id: string) => ({ id, label: `Sección ${id}`, icon: "i" })
const grupo = { label: "Grupo", icon: "g", hijos: ["b", "c"] }
const porId = { a: destino("a"), b: destino("b"), c: destino("c") }

function Desplazable({ children, $, ...props }: any) {
  const w = widget("Gtk.ScrolledWindow", props)
  for (const h of [children].flat()) if (h) w.append(h)
  $?.(w)
  return w
}

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/ajustes/panel/NavegacionAjustes.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => p === "ScrolledWindow" ? Desplazable : Reflect.get(t, p) }) },
      "ags/modulos/ajustes/panel/secciones": { ITEMS_NAVEGACION: [porId.a, grupo], SECCIONES_POR_ID: porId, esGrupo: (x: any) => "hijos" in x },
      "ags/estado/shell": { settingsPanelVisible: visible },
      "ags/utilidades/tamanoLamina": { espacioDisponible: () => ({ alto: 1000, ancho: 1000 }), seguirGeometriaMonitor: () => () => {} },
    },
  })
}

test("destinos, grupo desplegable y vuelta al grupo de la sección activa al cerrar", { skip: sinAgs }, () => {
  const seccion = estado("a")
  const elegidas: string[] = []
  const v = m.default({ seccion, seleccionar: (s: string) => { elegidas.push(s); seccion.poner(s) }, gdkmonitor: {}, navCompacta: estado(false) })
  const fila = (texto: string) => porClase(v, "sp-nav-item").find((f) => textos(f, false).includes(texto))!
  const hijos = porClase(v, "sp-nav-grupo-hijos")[0]
  assert.equal(valor(hijos.props.visible), false)
  pulsar(fila("Grupo"))
  assert.equal(valor(hijos.props.visible), true)
  for (const id of ["b", "c", "a"]) {
    pulsar(fila(`Sección ${id}`))
    assert.ok(tiene(fila(`Sección ${id}`), "active"))
  }
  assert.deepEqual(elegidas, ["b", "c", "a"])
  pulsar(fila("Grupo"))
  assert.equal(valor(hijos.props.visible), false)
  seccion.poner("c")
  assert.ok(tiene(fila("Grupo"), "con-activa"))
  visible.poner(false)
  assert.equal(valor(hijos.props.visible), true, "se reabre mostrando dónde estabas")
  desmontar()
})

test("la navegación de un monitor que se va no deja suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => m.default({ seccion: estado("a"), seleccionar: () => {}, gdkmonitor: {}, navCompacta: estado(false) }))
})
