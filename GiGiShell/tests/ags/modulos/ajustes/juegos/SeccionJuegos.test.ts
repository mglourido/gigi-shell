// Ajustes > Juegos: cada interruptor escribe lo suyo y, sin detección de juegos, se retira lo que no
// podría dispararse y se dice.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/juegos.json" with { type: "json" }

const prefs = ajustes({ escanerJuegos: true, gamingFreezeEnabled: false, pausaLuzNocturnaJuegos: false })
const apps = estado(["visor"] as string[])
const tearing = estado(false)

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/pantalla/service": { allowTearing: tearing, applyAllowTearing: espia("tearing") },
    "ags/modulos/ajustes/preferences": {
      ...prefs, pausaLuzNocturnaApps: apps, addPausaLuzNocturnaApp: espia("anadir"),
      removePausaLuzNocturnaApp: espia("quitar"),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/juegos/SeccionJuegos.tsx", { dobles: comunes })
}

test("interruptores, lista de pausa de luz nocturna y detección apagada", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  alternar(v, t.tearing.titulo)
  alternar(v, t.congelarTareas.titulo)
  assert.equal(textos(v).includes(t.pausaLuzNocturna.lista.titulo), false)
  alternar(v, t.pausaLuzNocturna.titulo)
  assert.deepEqual(anotado(), [["tearing", true], ["setGamingFreezeEnabled", true], ["setPausaLuzNocturnaJuegos", true]])
  assert.ok(textos(v).includes(t.pausaLuzNocturna.lista.titulo))
  const e = entrada(v, t.pausaLuzNocturna.lista.placeholder)
  e.set_text("editor de fotos")
  e.props.onActivate()
  pulsar(porClase(v, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["anadir", "editor de fotos"], ["quitar", "visor"]])

  assert.equal(textos(v).includes(t.pausaLuzNocturna.sinDeteccion), false)
  alternar(v, t.deteccion.titulo)
  assert.deepEqual(anotado(), [["setEscanerJuegos", false]])
  assert.ok(textos(v).includes(t.pausaLuzNocturna.sinDeteccion))
  assert.equal(textos(v).includes(t.congelarTareas.titulo), false)
  assert.ok(textos(v).includes(t.tearing.titulo))
  desmontar()
})
