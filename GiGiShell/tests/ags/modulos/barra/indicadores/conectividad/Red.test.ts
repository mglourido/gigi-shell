// Portal cautivo: mientras NetworkManager diga PORTAL o LIMITED se le pide recomprobar; con
// conectividad total, el sondeo se retira.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, GLib, sinAgs } from "../../../../_tsx.ts"
import { relojes, vencer } from "../../../../servicios/energia/_falsos.ts"

const C = { NONE: 1, PORTAL: 2, LIMITED: 3, FULL: 4 }
const esperas: number[] = []
const real = GLib.timeout_add_seconds
GLib.timeout_add_seconds = (p: number, s: number, fn: () => unknown) => (esperas.push(s), real(p, s, fn))

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/conectividad/Red.tsx", {
  exportar: ["vigilarPortal"],
  dobles: { "gi://AstalNetwork": { default: { Connectivity: C } } },
})

test("sondea cada diez segundos solo con portal, y una recomprobación cada vez", { skip: sinAgs }, () => {
  let cambiar = () => {}
  const pendientes: ((c: unknown, r: unknown) => void)[] = []
  let fallar = false
  const red = {
    connectivity: C.FULL,
    connect: (senal: string, fn: () => void) => { assert.equal(senal, "notify::connectivity"); cambiar = fn },
    client: {
      check_connectivity_async: (_c: unknown, fn: any) => {
        if (fallar) throw new Error("NM no responde")
        pendientes.push(fn)
      },
      check_connectivity_finish: () => { throw new Error("cancelada") },
    },
  }
  const conectividad = (v: number) => { red.connectivity = v; cambiar() }
  const avisar = console.warn
  console.warn = () => {}
  try {
    m.vigilarPortal(red)
    m.vigilarPortal(red)
    assert.equal(relojes.size, 0)
    conectividad(C.PORTAL)
    conectividad(C.LIMITED)
    assert.deepEqual([relojes.size, esperas], [1, [10]])
    vencer(); vencer()
    assert.equal(pendientes.length, 1, "con una en curso no se apila otra")
    pendientes[0](null, {})
    vencer()
    assert.equal(pendientes.length, 2, "aunque termine en error, la siguiente sale")
    pendientes[1](null, {})
    fallar = true; vencer(); fallar = false
    vencer()
    assert.equal(pendientes.length, 3, "y si ni arranca, tampoco se queda atascada")
    conectividad(C.FULL)
    assert.equal(relojes.size, 0)
    conectividad(C.PORTAL)
    red.connectivity = C.FULL; vencer()
    assert.equal(relojes.size, 0, "sin señal, el propio tic lo nota y se retira")
    conectividad(C.LIMITED)
    assert.equal(relojes.size, 1)
  } finally {
    console.warn = avisar
  }
})
