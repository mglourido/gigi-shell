import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../servicios/energia/_falsos.ts"

const [tecladoEnPantalla, ponerTeclado] = createState<{ conector: string, alto: number } | null>(null)
const limpiezas: (() => void)[] = []
simular({ "ags": { onCleanup: (fn: () => void) => limpiezas.push(fn) }, "../servicios/dispositivos/tecladoVirtual": { tecladoEnPantalla } })
const { altoTeclado, espacioDisponible, medidasLamina, seguirGeometriaMonitor, seguirTamanoLamina } = await import("../../../ags/utilidades/tamanoLamina.ts")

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

test("el hueco disponible descuenta márgenes y el teclado de ese monitor", () => {
  ponerTeclado({ conector: "FALSO-1", alto: 200 })
  const monitor = { get_geometry: () => ({ width: 30, height: 1000 }), get_connector: () => "FALSO-1" } as never
  assert.equal(altoTeclado(monitor), 200)
  assert.equal(altoTeclado(monitor, null), 0)
  assert.deepEqual(espacioDisponible(monitor), { ancho: 0, alto: 752 })
  ponerTeclado(null)
})

test("la lámina se reajusta al cambiar la resolución o salir el teclado, y se desconecta al cerrarse", () => {
  let alto = 600, desconectado = false
  let geometria = () => {}
  const monitor = {
    get_geometry: () => ({ width: 800, height: alto }), get_connector: () => "FALSO-1",
    connect: (_s: string, fn: () => void) => { geometria = fn; return 7 },
    disconnect: (id: number) => { desconectado = id === 7 },
  } as never
  const pedidos: number[][] = []
  const widget = { set_size_request: (a: number, h: number) => pedidos.push([a, h]) } as never
  limpiezas.length = 0
  seguirTamanoLamina(monitor, { ancho: 500, alto: 700 })(widget)
  alto = 400
  geometria()
  ponerTeclado({ conector: "FALSO-1", alto: 100 })
  assert.deepEqual(pedidos, [[500, 352], [500, 252]])
  for (const limpiar of limpiezas) limpiar()
  ponerTeclado(null)
  assert.equal(pedidos.length, 2, "cerrada ya no reacciona")
  assert.equal(desconectado, true)

  let avisos = 0
  seguirGeometriaMonitor(monitor, () => avisos++)(widget)
  geometria()
  assert.equal(avisos, 1)
})
