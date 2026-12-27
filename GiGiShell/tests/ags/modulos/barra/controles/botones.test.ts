// Los dos botones sueltos del extremo derecho: energía y teclado en pantalla. Cada clic, su orden.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, espia } from "../../_dobles.ts"

const ruta = "ags/modulos/barra/controles"
let energia: any, teclado: any
if (!sinAgs) {
  const dobles = {
    "ags/estado/shell": { openPowerMenu: espia("menuEnergia") },
    "ags/servicios/dispositivos/tecladoVirtual": { alternarVisibilidadTeclado: espia("teclado") },
  }
  energia = await cargarTsx(`${ruta}/BotonMenuEnergia.tsx`, { dobles })
  teclado = await cargarTsx(`${ruta}/BotonTecladoVirtual.tsx`, { dobles })
}

test("energía abre su menú y el teclado alterna el teclado en pantalla", { skip: sinAgs }, () => {
  anotado()
  pulsar(energia.default())
  pulsar(teclado.default())
  assert.deepEqual(anotado(), [["menuEnergia"], ["teclado"]])
})
