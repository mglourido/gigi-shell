// El selector de Hz del ahorro de energía: la unión de lo que ofrecen los monitores, sin perder la
// frecuencia guardada aunque su monitor esté desenchufado.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/energia/SeccionEnergia.tsx", {
  exportar: ["hzDisponibles"],
  dobles: { "ags/estado/shell": {} },
})

test("lee los `availableModes` de Hyprland, redondea, quita repetidos y ordena de mayor a menor", { skip: sinAgs }, () => {
  const monitores = [
    { availableModes: ["2560x1440@164.99800Hz", "1920x1080@60.00Hz", "1920x1080@59.94Hz"] },
    { availableModes: ["1920x1080@143.98Hz", "raro"] },
    {},
  ]
  assert.deepEqual(m.hzDisponibles(monitores, 60), [165, 144, 60])
  assert.deepEqual(m.hzDisponibles(monitores, 48), [165, 144, 60, 48])
  assert.deepEqual(m.hzDisponibles([], 75), [75])
})
