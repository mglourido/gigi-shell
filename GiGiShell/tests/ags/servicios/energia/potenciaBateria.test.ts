// Lectura de power_now compartida entre barras: microvatios a vatios, una sola lectura en vuelo
// y sondeo parado sin nadie mirando.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, relojes, simular, vencer } from "./_falsos.ts"

const PROPIA = "/sys/class/power_supply/BATX/power_now"
const BAT0 = "/sys/class/power_supply/BAT0/power_now"
const existentes = new Set<string>()
const lecturas: { ruta: string; entregar: (t: string | Error) => void }[] = []
simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => existentes.has(r) } },
  "gi://AstalBattery": { default: { get_default: () => ({ nativePath: "/sys/class/power_supply/BATX" }) } },
  "gi://Gio": { default: { File: { new_for_path: (ruta: string) => ({
    load_contents_async: (_c: unknown, cb: any) => lecturas.push({ ruta, entregar: (t) => cb({
      load_contents_finish: () => {
        if (t instanceof Error) throw t
        return [true, new TextEncoder().encode(t)]
      },
    }, null) }),
  }) } } },
})
let n = 0
async function cargar() {
  lecturas.length = 0; relojes.clear(); existentes.clear()
  return (await import(`../../../../ags/servicios/energia/potenciaBateria.ts?${++n}`)).suscribirPotenciaBateria as
    (f: (v: number | null) => void) => () => void
}

test("una lectura para todos, en vatios, y para al irse el último", async () => {
  const suscribir = await cargar()
  existentes.add(PROPIA); existentes.add(BAT0)
  const a: (number | null)[] = [], b: (number | null)[] = []
  const quitarA = suscribir((v) => a.push(v))
  vencer() // con la lectura en vuelo no se apila otra
  assert.deepEqual(lecturas.map((l) => l.ruta), [PROPIA])
  lecturas[0].entregar("12500000\n")
  const quitarB = suscribir((v) => b.push(v))
  assert.deepEqual([a, b], [[12.5], [12.5]])
  vencer()
  lecturas[1].entregar("basura")
  assert.deepEqual([a.at(-1), b.at(-1)], [null, null])
  vencer()
  lecturas[2].entregar("-3000000")
  assert.equal(a.at(-1), null, "una potencia negativa no es una lectura")
  quitarA(); quitarA()
  assert.equal(relojes.size, 1)
  quitarB()
  assert.equal(relojes.size, 0)
})

test("sin fichero publica null y lo reintenta; BAT0 de reserva", async () => {
  const suscribir = await cargar()
  const vistos: (number | null)[] = []
  suscribir((v) => vistos.push(v))
  assert.deepEqual([vistos, lecturas.length], [[null], 0])
  existentes.add(BAT0)
  vencer()
  assert.equal(lecturas[0].ruta, BAT0)
  lecturas[0].entregar(new Error("desaparecida"))
  assert.deepEqual(vistos, [null, null])
})

test("una lectura que llega sin consumidores no se publica", async () => {
  const suscribir = await cargar()
  existentes.add(BAT0)
  const vistos: (number | null)[] = []
  suscribir((v) => vistos.push(v))()
  lecturas[0].entregar("1000000")
  assert.deepEqual(vistos, [])
})
