// El fichero de puntos dulces lo puede haber tocado cualquiera: solo entran volúmenes válidos.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../energia/_falsos.ts"

const guardados: unknown[] = []
simular({
  ags: { createState },
  "../almacenamiento/json": {
    cargarJson: () => ({ "dev:spk:a": 0.6, "dev:spk:b": "0.5", "dev:spk:c": -1, "dev:spk:d": null }),
    rutaConfig: (n: string) => `/falso/${n}`,
    saveJsonAsync: (_r: string, v: unknown) => guardados.push(v),
  },
})
const p = await import("../../../../ags/servicios/multimedia/puntosDulces.ts")

test("descarta lo que no sea un volumen y no guarda basura", () => {
  assert.deepEqual(p.puntosDulces.get(), { "dev:spk:a": 0.6 })
  p.fijarPuntoDulce("dev:spk:a", NaN)
  assert.equal(guardados.length, 0)
  p.fijarPuntoDulce("dev:mic:e", 1.2)
  assert.deepEqual(guardados.at(-1), { "dev:spk:a": 0.6, "dev:mic:e": 1.2 })
})
