// Lectura de power_now compartida entre barras: microvatios a vatios, una sola lectura en vuelo
// y sondeo parado sin nadie mirando.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, relojes, simular, vencer } from "./_falsos.ts"

const BAT0 = "/sys/class/power_supply/BAT0/power_now"
const BAT1 = "/sys/class/power_supply/BAT1/power_now"
const existentes = new Set<string>()
const lecturas: { ruta: string; entregar: (t: string | Error) => void }[] = []
// nombre en power_supply → sus atributos
const suministros = new Map<string, Record<string, string>>()
const poner = (nombre: string, atributos: Record<string, string> = { type: "Battery" }) => {
  suministros.set(nombre, atributos)
  if (atributos.type === "Battery") existentes.add(`/sys/class/power_supply/${nombre}/power_now`)
}
simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => existentes.has(r), file_get_contents: (r: string) => {
    const [nombre, atributo] = r.split("/").slice(-2)
    const valor = suministros.get(nombre)?.[atributo]
    if (valor === undefined) throw new Error("no existe")
    return [true, new TextEncoder().encode(`${valor}\n`)]
  } } },
  "gi://Gio": { default: { FileQueryInfoFlags: { NONE: 0 }, File: { new_for_path: (ruta: string) => ({
    enumerate_children: () => {
      const nombres = [...suministros.keys()]
      return { next_file: () => { const n = nombres.shift(); return n ? { get_name: () => n } : null }, close: () => {} }
    },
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
  lecturas.length = 0; relojes.clear(); existentes.clear(); suministros.clear()
  return (await import(`../../../../ags/servicios/energia/potenciaBateria.ts?${++n}`)).suscribirPotenciaBateria as
    (f: (v: number | null) => void) => () => void
}

test("una lectura para todos, en vatios, y para al irse el último", async () => {
  const suscribir = await cargar()
  poner("BAT1")
  poner("AC", { type: "Mains" })
  poner("hidpp_battery_0", { type: "Battery", scope: "Device" })
  poner("BAT0", { type: "Battery", present: "0" })
  const a: (number | null)[] = [], b: (number | null)[] = []
  const quitarA = suscribir((v) => a.push(v))
  vencer() // con la lectura en vuelo no se apila otra
  assert.deepEqual(lecturas.map((l) => l.ruta), [BAT1])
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

test("sin batería publica null y lo reintenta", async () => {
  const suscribir = await cargar()
  const vistos: (number | null)[] = []
  suscribir((v) => vistos.push(v))
  assert.deepEqual([vistos, lecturas.length], [[null], 0])
  poner("BAT0")
  vencer()
  assert.equal(lecturas[0].ruta, BAT0)
  lecturas[0].entregar(new Error("desaparecida"))
  assert.deepEqual(vistos, [null, null])
})

test("una lectura que llega sin consumidores no se publica", async () => {
  const suscribir = await cargar()
  poner("BAT0")
  const vistos: (number | null)[] = []
  suscribir((v) => vistos.push(v))()
  lecturas[0].entregar("1000000")
  assert.deepEqual(vistos, [])
})

test("con dos baterías no publica la de una; al quitar la extraíble vuelve a medir", async () => {
  const suscribir = await cargar()
  poner("BAT0"); poner("BAT1")
  const vistos: (number | null)[] = []
  const quitar = suscribir((v) => vistos.push(v))
  assert.deepEqual([vistos, lecturas.length], [[null], 0])
  quitar()
  suministros.delete("BAT1"); existentes.delete(BAT1)
  suscribir(() => {})
  assert.deepEqual(lecturas.map((l) => l.ruta), [BAT0])
})
