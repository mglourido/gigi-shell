import { test } from "node:test"
import assert from "node:assert/strict"
import { etiquetaControl, ordenarControles, parsearControles } from "../../../../ags/servicios/camara/controlesDatos.ts"

// Formato de `v4l2-ctl --list-ctrls-menus`; valores inventados.
const CONTROLES = `
User Controls

                     brightness 0x00980900 (int)    : min=-64 max=64 step=1 default=0 value=-12
        white_balance_automatic 0x0098090c (bool)   : default=1 value=1
      white_balance_temperature 0x0098091a (int)    : min=2800 max=6500 step=10 default=4600 value=4600 flags=inactive
           power_line_frequency 0x00980918 (menu)   : min=0 max=2 default=2 value=1
				0: Disabled
				1: 50 Hz
				2: 60 Hz
                    reset_todo  0x00980919 (button) : flags=write-only, execute-on-write

Camera Controls

                  auto_exposure 0x009a0901 (menu)   : min=0 max=3 default=3 value=3
				1: Manual Mode
				3: Aperture Priority Mode
                  control_nuevo 0x009a0999 (int64)  : min=0 max=10 step=0 default=5
`

test("cada tipo se lee con su rango, estado y opciones", () => {
  const c = Object.fromEntries(parsearControles(CONTROLES).map((x) => [x.nombre, x]))
  assert.deepEqual(Object.keys(c), ["brightness", "white_balance_automatic", "white_balance_temperature",
    "power_line_frequency", "auto_exposure", "control_nuevo"])
  assert.deepEqual([c.brightness.min, c.brightness.max, c.brightness.valor, c.brightness.inactivo], [-64, 64, -12, false])
  assert.deepEqual([c.white_balance_automatic.tipo, c.white_balance_automatic.min, c.white_balance_automatic.max], ["bool", 0, 1])
  assert.equal(c.white_balance_temperature.inactivo, true)
  assert.deepEqual(c.power_line_frequency.opciones.map((o) => o.etiqueta), ["Disabled", "50 Hz", "60 Hz"])
  // Los valores de un menú no son consecutivos.
  assert.deepEqual(c.auto_exposure.opciones.map((o) => o.valor), [1, 3])
  // Sin `value=` vale el de fábrica, y un paso 0 no puede dejar el mando inmóvil.
  assert.deepEqual([c.control_nuevo.valor, c.control_nuevo.paso], [5, 1])
})

test("salida vacía o de error: sin controles", () => {
  assert.deepEqual(parsearControles(""), [])
  assert.deepEqual(parsearControles("Cannot open device /dev/video0, exiting.\n"), [])
})

test("orden fijo arriba, el resto por etiqueta, y lo desconocido se ve legible", () => {
  const orden = ordenarControles(parsearControles(CONTROLES)).map((c) => c.nombre)
  assert.deepEqual(orden, ["brightness", "white_balance_automatic", "white_balance_temperature",
    "auto_exposure", "power_line_frequency", "control_nuevo"])
  assert.equal(etiquetaControl("brightness"), "Brillo")
  assert.equal(etiquetaControl("control_nuevo"), "Control nuevo")
})
