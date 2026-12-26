// Opacidad de ventanas en ahorro: el JSON que lee ventanas.lua al recargar y la llamada exacta a
// la función del config. El JSON va ANTES del eval, o un reload repondría el valor viejo.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, GLib, simular, sistema } from "./_falsos.ts"

const RUTA = "/falso/config/gigishell/opacidad-ventanas.json"
const [forzada, forzar] = createState(false)
simular({
  "gi://GLib": { default: GLib },
  "ags/process": { execAsync },
  "./powerState": { opacidadVentanasForzada: forzada },
})
ficheros.set(RUTA, '{"forzada":false}')
const enDiscoAlLanzar: string[] = []
sistema.responder = () => { enDiscoAlLanzar.push(ficheros.get(RUTA)!); return "" }
const { initOpacidadVentanas } = await import("../../../../ags/servicios/energia/opacidadVentanas.ts")
const eval_ = (v: boolean) =>
  ["hyprctl", "eval", `GiGiShell and GiGiShell.opacidad_ahorro and GiGiShell.opacidad_ahorro(${v})`]

test("arrancar sin cambios no toca el compositor; cada transición escribe y llama", () => {
  initOpacidadVentanas(); initOpacidadVentanas()
  assert.deepEqual(ejecutados, [])
  forzar(true)
  forzar(false)
  assert.deepEqual(ejecutados, [eval_(true), eval_(false)])
  assert.deepEqual(enDiscoAlLanzar.map((t) => JSON.parse(t)), [{ forzada: true }, { forzada: false }])
})
