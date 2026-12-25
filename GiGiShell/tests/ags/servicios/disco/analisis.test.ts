import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, execAsync, ficheros, simular, sistema } from "../energia/_falsos.ts"

simular({
  "gi://GLib": { default: { ...GLib, get_user_cache_dir: () => "/falso/cache", build_filenamev: (p: string[]) => p.join("/") } },
  "ags/process": { execAsync },
})
const { analizar, leerCache } = await import("../../../../ags/servicios/disco/analisis.ts")
const CACHE = "/falso/cache/gigishell/almacenamiento.json"
const informe = (extra: object) => JSON.stringify({
  version: 3, epoch: 100,
  discos: [{ punto: "/", total: 100, usado: 40 }, { total: 1 }],
  categorias: [{ id: "papelera", bytes: null }, { bytes: 3 }],
  apps: [{ nombre: "inventada", bytes: 1 }, {}],
  ...extra,
})

test("sin caché, rota o de otra versión no hay análisis anterior", () => {
  assert.equal(leerCache(), null)
  for (const contenido of ["{ roto", "null", informe({ version: 2 })]) {
    ficheros.set(CACHE, contenido)
    assert.equal(leerCache(), null, contenido)
  }
})

test("un informe parcial degrada campo a campo: «no medido» no se convierte en 0", () => {
  ficheros.set(CACHE, informe({}))
  const a = leerCache()!
  assert.equal(a.discos.length, 1)
  assert.equal(a.discos[0].libre, 0)
  assert.deepEqual([a.categorias.length, a.categorias[0].bytes], [1, null])
  assert.equal(a.apps.length, 1)
})

test("analizar guarda lo bueno y no pisa la caché con una salida ilegible", async () => {
  ficheros.delete(CACHE)
  sistema.responder = () => informe({ epoch: 200 })
  assert.equal((await analizar()).epoch, 200)
  assert.equal(leerCache()?.epoch, 200)
  sistema.responder = () => "error: algo"
  await assert.rejects(analizar())
  assert.equal(leerCache()?.epoch, 200)
})
