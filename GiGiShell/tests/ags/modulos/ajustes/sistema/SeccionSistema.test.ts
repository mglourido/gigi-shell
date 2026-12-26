// Ajustes > Sistema: la ficha se pinta con lo guardado, se refresca al terminar el sondeo (salvo si ya
// se cerró) y los tres interruptores de supervisión escriben lo suyo.
import assert from "node:assert/strict"
import test from "node:test"
import { textos, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/sistema.json" with { type: "json" }
import p from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }

const prefs = ajustes({ batteryMonitorEnabled: true, tempMonitorEnabled: true, ramMonitorEnabled: false })
const ficha = (valor: string) => ({ groups: [{ icon: "i", title: "Equipo", items: [{ label: "Kernel", value: valor }, { label: "GPU", value: "x" }] }] })
let cache: any = null
let sondeo: (v: unknown) => void

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/modulos/ajustes/preferences": prefs,
    "ags/modulos/ajustes/sistema/informacion": {
      leerCache: () => cache, guardarCache: espia("guardarCache"),
      construir: (s: any) => s ? ficha(s.kernel) : { groups: [] },
      sondear: () => new Promise((r) => { sondeo = r }),
    },
  })
  comunes["ags/modulos/ajustes/sistema/SupervisionSistema"] =
    await cargarTsx("ags/modulos/ajustes/sistema/SupervisionSistema.tsx", { dobles: comunes })
  m = await cargarTsx("ags/modulos/ajustes/sistema/SeccionSistema.tsx", { dobles: comunes })
}

test("sin caché muestra que está cargando y luego la ficha, que queda guardada", { skip: sinAgs }, async () => {
  cache = null
  const v = m.default({ vista: "informacion" })
  anotado()
  assert.ok(textos(v).includes(t.seccion.cargando))
  sondeo({ kernel: "9.9" })
  await turno()
  assert.ok(textos(v).includes("9.9") && textos(v).includes("Kernel"))
  assert.equal(textos(v).includes(t.seccion.cargando), false)
  assert.deepEqual(anotado(), [["guardarCache", { kernel: "9.9" }]])
  desmontar()
})

test("con caché pinta al momento; cerrado antes del sondeo ya no se repinta", { skip: sinAgs }, async () => {
  cache = { kernel: "1.0" }
  const v = m.default({ vista: "informacion" })
  assert.ok(textos(v).includes("1.0"))
  desmontar()
  sondeo({ kernel: "2.0" })
  await turno()
  assert.ok(textos(v).includes("1.0"))
  anotado()
})

test("supervisión: batería, temperatura y memoria", { skip: sinAgs }, () => {
  const v = m.default({ vista: "supervision" })
  anotado()
  alternar(v, p.monitores.bateria.titulo)
  alternar(v, p.monitores.temperatura.titulo)
  alternar(v, p.monitores.memoria.titulo)
  assert.deepEqual(anotado(), [["setBatteryMonitorEnabled", false], ["setTempMonitorEnabled", false], ["setRamMonitorEnabled", true]])
  desmontar()
})
