// Carátulas remotas: una descarga a medias no puede darse por buena.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execAsync, ejecutados, GLib, sistema, simular } from "../energia/_falsos.ts"

const existentes = new Set<string>()
const borrados: string[] = []
simular({
  "gi://GLib": {
    default: {
      ...GLib,
      FileTest: { IS_REGULAR: 2 },
      get_user_cache_dir: () => "/falso/cache",
      file_test: (ruta: string) => existentes.has(ruta),
      idle_add: () => 0,
    },
  },
  "gi://Gio": {
    default: {
      FileQueryInfoFlags: { NONE: 0 },
      File: {
        new_for_path: (ruta: string) => ({
          delete: () => { borrados.push(ruta); existentes.delete(ruta) },
          enumerate_children: () => { throw new Error("sin directorio") },
        }),
      },
    },
  },
  "ags/process": { execAsync },
})
const c = await import("../../../../ags/servicios/multimedia/cacheCaratulas.ts")

test("pedir la misma carátula mientras baja espera a la descarga, no entrega el fichero a medias", async () => {
  let terminar!: () => void
  sistema.responder = (argv) => {
    existentes.add(argv[3])          // curl crea el destino en cuanto llega el primer bloque
    return new Promise<string>((r) => { terminar = () => r("") })
  }
  const primera = c.resolverCaratulaRemota("https://ejemplo.invalid/a.jpg")
  let segundaLista = false
  const segunda = c.resolverCaratulaRemota("https://ejemplo.invalid/a.jpg")
  void segunda.then(() => { segundaLista = true })
  await new Promise((r) => setImmediate(r))
  assert.equal(segundaLista, false)
  terminar()
  assert.equal(await primera, await segunda)
  assert.equal(ejecutados.length, 1)
})

test("ya en caché no se vuelve a descargar, y una descarga fallida no deja fichero", async () => {
  const antes = ejecutados.length
  await c.resolverCaratulaRemota("https://ejemplo.invalid/a.jpg")
  assert.equal(ejecutados.length, antes)

  sistema.responder = (argv) => { existentes.add(argv[3]); throw new Error("curl 22") }
  await assert.rejects(c.resolverCaratulaRemota("https://ejemplo.invalid/b.png?x=1"))
  assert.equal(borrados.length, 1)
  assert.match(borrados[0], /^\/falso\/cache\/ags\/media\/c[0-9a-f]+\.png$/)
})
