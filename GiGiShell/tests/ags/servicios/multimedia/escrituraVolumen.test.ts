// Escritura de volumen: hasta 1,5 por la propiedad de AstalWp (que recorta en silencio), por encima
// con `wpctl`, de una en una. Y en un endpoint recién aparecido, esperar y comprobar.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, GLib, relojes, sistema, simular, turno, vencer } from "../energia/_falsos.ts"

simular({ "gi://GLib": { default: GLib }, "ags/process": { execAsync } })
const e = await import("../../../../ags/servicios/multimedia/escrituraVolumen.ts")

beforeEach(() => { ejecutados.length = 0; relojes.clear(); sistema.responder = () => "" })

let id = 100
function crearEndpoint(volumen = 1) {
  const manejadores = new Map<number, () => void>()
  const escrituras: number[] = []
  let real = volumen
  let n = 1
  return {
    id: id++,
    escrituras,
    manejadores,
    aceptaEscrituras: true,
    get volume() { return real },
    set volume(v: number) { escrituras.push(v); if (this.aceptaEscrituras) real = Math.min(1.5, v) },
    connect(_s: string, cb: () => void) { manejadores.set(n, cb); return n++ },
    disconnect(m: number) { manejadores.delete(m) },
    notificar() { for (const cb of [...manejadores.values()]) cb() },
  }
}

test("hasta el 150 % va por la propiedad, sin procesos", () => {
  const ep = crearEndpoint()
  e.fijarVolumenEndpoint(ep, 1.5)
  e.fijarVolumenEndpoint(ep, 0.3)
  assert.deepEqual(ep.escrituras, [1.5, 0.3])
  assert.equal(ejecutados.length, 0)
})

test("por encima va por `wpctl`, y un arrastre solo lanza el último valor", () => {
  const ep = crearEndpoint()
  for (const v of [1.6, 1.7, 1.8]) e.fijarVolumenEndpoint(ep, v)
  vencer()
  assert.deepEqual(ejecutados, [["wpctl", "set-volume", `${ep.id}`, "1.80"]])
  assert.deepEqual(ep.escrituras, [])
})

test("bajar antes de que se lance el `wpctl` lo cancela", () => {
  const ep = crearEndpoint()
  e.fijarVolumenEndpoint(ep, 1.9)
  e.fijarVolumenEndpoint(ep, 0.5)
  vencer()
  assert.equal(ejecutados.length, 0)
  assert.equal(ep.volume, 0.5)
})

test("bajar con un `wpctl` en vuelo se re-aplica al terminar: no se queda en el valor alto", async () => {
  const ep = crearEndpoint()
  let terminar!: () => void
  sistema.responder = () => new Promise<string>((r) => { terminar = () => r("") })
  e.fijarVolumenEndpoint(ep, 1.9)
  vencer()
  e.fijarVolumenEndpoint(ep, 0.4)
  ep.escrituras.length = 0
  terminar()
  await turno(); await turno()
  assert.deepEqual(ep.escrituras, [0.4])
})

test("un endpoint que desaparece no lanza lo que tenía pendiente", () => {
  const ep = crearEndpoint()
  e.fijarVolumenEndpoint(ep, 1.8)
  e.olvidarEndpoint(ep.id)
  vencer()
  assert.equal(ejecutados.length, 0)
})

test("recién aparecido: no escribe hasta que avisa o vence la espera, y comprueba que cuaja", () => {
  const ep = crearEndpoint(0)
  let terminado = 0
  e.aplicarAlInicializar(ep, () => 0.3, { alTerminar: () => terminado++ })
  assert.deepEqual(ep.escrituras, [], "escribir en el acto se pierde o sube el volumen")
  ep.notificar()
  assert.deepEqual(ep.escrituras, [])
  vencer()
  assert.deepEqual(ep.escrituras, [0.3])
  vencer()
  assert.equal(terminado, 1)
  assert.equal(ep.manejadores.size, 0)
})

test("si no cuaja reintenta un número acotado de veces y se rinde", () => {
  const ep = crearEndpoint(1)
  ep.aceptaEscrituras = false
  let terminado = 0
  e.aplicarAlInicializar(ep, () => 0.3, { alTerminar: () => terminado++ })
  for (let i = 0; i < 20; i++) vencer()
  assert.equal(ep.escrituras.length, 5)
  assert.equal(terminado, 1)
  assert.equal(relojes.size, 0)
})

test("sin objetivo, o cancelado, no escribe", () => {
  const ep = crearEndpoint(1)
  e.aplicarAlInicializar(ep, () => undefined)
  vencer()
  const cancelar = e.aplicarAlInicializar(ep, () => 0.3)
  cancelar()
  vencer()
  assert.deepEqual(ep.escrituras, [])
  assert.equal(ep.manejadores.size, 0)
})
