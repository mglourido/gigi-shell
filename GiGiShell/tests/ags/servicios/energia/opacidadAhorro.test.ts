// La opacidad de las láminas: un solo proveedor CSS propio, que se recarga con las variables y se
// vacía al salir. Con `app.apply_css` se acumularían proveedores o se perdería el tema.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "./_falsos.ts"

const [suspendida, suspender] = createState(true)
const hojas: string[] = []
const anadidos: unknown[][] = []
class CssProvider { load_from_string(css: string) { hojas.push(css) } connect() {} }
simular({
  "gi://Gdk": { default: { Display: { get_default: () => "pantalla" } } },
  "ags/gtk4": { Gtk: {
    CssProvider, STYLE_PROVIDER_PRIORITY_USER: 800,
    StyleContext: { add_provider_for_display: (...a: unknown[]) => anadidos.push(a) },
  } },
  "./powerState": { transparenciaSuspendida: suspendida },
})
const { initOpacidadAhorro } = await import("../../../../ags/servicios/energia/opacidadAhorro.ts")
const { hojaOpaca } = await import("../../../../ags/servicios/energia/opacidadCss.ts")

test("aplica el estado al arrancar y en cada cambio con un único proveedor", () => {
  initOpacidadAhorro(); initOpacidadAhorro()
  suspender(false); suspender(true)
  assert.equal(anadidos.length, 1)
  assert.deepEqual([anadidos[0][0], anadidos[0][2]], ["pantalla", 800])
  assert.deepEqual(hojas, [hojaOpaca(true), hojaOpaca(false), hojaOpaca(true)])
  assert.match(hojas[0], /--lamina-/)
})
