// `launchApp` es la única puerta de salida de Orion: qué llega al lanzador y qué al historial.
// Con el catálogo se prueba también que un consumidor roto no deja sin refrescar a los demás.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"
import {
  registrarInvalidadorCatalogo, invalidarCatalogoApps,
} from "../../../../../ags/servicios/aplicaciones/invalidacionCatalogo.ts"

const lanzados: string[] = []
const historial: unknown[][] = []
simular({
  "../../../utilidades/lanzarAnclado": { lanzarAnclado: (c: string) => lanzados.push(c) },
  "./historial": { registrarApp: (...a: unknown[]) => historial.push(a) },
})
const { launchApp } = await import("../../../../../ags/modulos/orion/data/launch.ts")

test("una línea vacía no lanza ni deja rastro; sin identidad lanza sin historial", () => {
  launchApp("   ", { id: "a", nombre: "A" })
  launchApp("  visor --x  ")
  launchApp("editor", { id: "e", nombre: "E" })
  assert.deepEqual(lanzados, ["visor --x", "editor"])
  assert.deepEqual(historial, [["abierta", { id: "e", nombre: "E" }, "editor"]])
})

test("invalidar el catálogo llega a todos aunque uno falle, y darse de baja es definitivo", () => {
  let veces = 0
  registrarInvalidadorCatalogo(() => { throw new Error("roto") })
  const baja = registrarInvalidadorCatalogo(() => { veces++ })
  invalidarCatalogoApps()
  baja()
  baja()
  invalidarCatalogoApps()
  assert.equal(veces, 1)
})
