// El mosaico de Ajustes rápidos y los botones de modo de pantalla: clic, clic derecho y estado activo.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar, deTipo, espia } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const activo = estado("" as string)
const modos = estado([] as { id: string; nombre: string }[])

let mosaico: any, pantalla: any
if (!sinAgs) {
  const dobles = {
    "ags/modulos/ajustes-rapidos/componentes/TextoAcotadoQs": { default: (p: any) => widget("texto", p) },
    "ags/modulos/ajustes-rapidos/componentes/CajaFluidaQs": { default: (p: any) => widget("caja", {}, []) },
    "ags/servicios/pantalla/service": { idModoActivo: activo, modosPantalla: modos, alternarModo: espia("modo") },
  }
  const RUTA = "ags/modulos/ajustes-rapidos/componentes"
  mosaico = await cargarTsx(`${RUTA}/QsTile.tsx`, { dobles })
  dobles["ags/modulos/ajustes-rapidos/componentes/CajaFluidaQs"] = { default: (p: any) => {
    const caja = widget("caja")
    for (const h of [p.children].flat()) caja.append(h)
    return caja
  } }
  pantalla = await cargarTsx(`${RUTA}/ModosPantallaQs.tsx`, { dobles })
}

test("mosaico: clic y clic derecho van a sus acciones; la clase sigue al estado", { skip: sinAgs }, () => {
  const encendido = estado(false), aviso = estado(false)
  const v = mosaico.default({
    icon: "i", label: "Wi-Fi", subtitle: "Red", active: encendido, avisoActivo: aviso, claseActiva: "alerta",
    onToggle: espia("abrir"), onRightClick: espia("alternar"),
  })
  anotado()
  pulsar(v)
  const [derecho] = deTipo(v, "Gtk.GestureClick")
  derecho.props.onPressed()
  assert.deepEqual(anotado().map((a) => a[0]), ["abrir", "alternar"])
  assert.ok(!tiene(v, "active"))
  encendido.poner(true)
  aviso.poner(true)
  assert.ok(tiene(v, "active") && tiene(v, "alerta"))
  assert.ok(tiene(mosaico.default({ icon: "i", label: "", subtitle: "", active: true, onToggle: () => {} }), "active"))
})

test("modos de pantalla: cada botón alterna su modo y marca el activo; sin modos no se ven", { skip: sinAgs }, () => {
  modos.poner([])
  assert.equal(valor(pantalla.default().props.visible), false)
  modos.poner([{ id: "cine", nombre: "Cine" }, { id: "noche", nombre: "Noche" }])
  const v = pantalla.default()
  anotado()
  const botones = porClase(v, "qs-modo-tile")
  assert.equal(botones.length, 2)
  pulsar(botones[1])
  assert.deepEqual(anotado(), [["modo", "noche"]])
  activo.poner("noche")
  assert.ok(tiene(botones[1], "active") && !tiene(botones[0], "active"))
  desmontar()
})
