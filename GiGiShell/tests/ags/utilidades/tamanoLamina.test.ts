import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../servicios/energia/_falsos.ts"

const [tecladoEnPantalla, ponerTeclado] = createState<{ conector: string, alto: number } | null>(null)
simular({ "ags": { onCleanup: () => {} }, "../servicios/dispositivos/tecladoVirtual": { tecladoEnPantalla } })
const { medidasLamina } = await import("../../../ags/utilidades/tamanoLamina.ts")

test("la lámina cabe en el monitor y solo cede al teclado del suyo", () => {
  const monitor = { get_geometry: () => ({ width: 800, height: 600 }), get_connector: () => "FALSO-1" } as never
  assert.deepEqual(medidasLamina(monitor, { ancho: 1000, alto: 400 }), { ancho: 752, alto: 400 })
  ponerTeclado({ conector: "FALSO-2", alto: 300 })
  assert.equal(medidasLamina(monitor, { ancho: 100, alto: 900 }).alto, 552)
  ponerTeclado({ conector: "FALSO-1", alto: 300 })
  assert.equal(medidasLamina(monitor, { ancho: 100, alto: 900 }).alto, 252)
  ponerTeclado({ conector: "FALSO-1", alto: 900 })
  assert.equal(medidasLamina(monitor, { ancho: 100, alto: 900 }).alto, 0)
})
