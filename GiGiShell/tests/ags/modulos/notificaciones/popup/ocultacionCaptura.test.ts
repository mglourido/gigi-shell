// Los popups se esconden mientras se captura la pantalla y nunca se quedan escondidos.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

let plazo = 0
simular({ ags: { createState }, "gi://GLib": { default: {
  ...GLib, timeout_add: (p: number, ms: number, f: () => unknown) => ((plazo = ms), GLib.timeout_add(p, ms, f)),
} } })
const m = await import("../../../../../ags/modulos/notificaciones/popup/ocultacionCaptura.ts")

test("se ocultan, vuelven al terminar y hay un tope por si la captura no avisa", () => {
  m.ocultarPopupsParaCaptura()
  m.ocultarPopupsParaCaptura()
  assert.deepEqual([m.popupsOcultosPorCaptura.get(), relojes.size, plazo], [true, 1, 5000])
  m.mostrarPopupsTrasCaptura()
  assert.deepEqual([m.popupsOcultosPorCaptura.get(), relojes.size], [false, 0])
  m.ocultarPopupsParaCaptura()
  vencer()
  assert.equal(m.popupsOcultosPorCaptura.get(), false)
})
