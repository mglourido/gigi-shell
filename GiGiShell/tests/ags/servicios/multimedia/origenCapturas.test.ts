// El indicador de micrófono tal como lo monta la barra (`Microfono.tsx`): cada cambio del veredicto
// vuelve a sincronizar. Lo que no puede pasar nunca es un micro abierto sin aviso, ni un `pactl`
// relanzándose sin fin cuando no contesta o no conoce una captura.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, sistema, simular, turno, vencer } from "../energia/_falsos.ts"

sistema.programas.add("pactl")
simular({
  "gi://GLib": { default: GLib },
  ags: { createState },
  "ags/process": { execAsync },
})
const o = await import("../../../../ags/servicios/multimedia/origenCapturas.ts")
const c = await import("../../../../ags/servicios/multimedia/capturasMicrofono.ts")

let capturas: { name: string; description: string; serial: number }[] = []
let visible = false
function sync() {
  o.sincronizarOrigenes(capturas)
  visible = c.hayUsoDeMicrofono(capturas, [], o.origenCapturas.get(),
    o.clasificacionPendiente.get() ? "espera" : "cuenta")
}
o.origenCapturas.subscribe(sync)
o.clasificacionPendiente.subscribe(sync)

const captura = (serial: number) => ({ name: "recStream", description: `app-${serial}`, serial })

/** Deja correr temporizadores y promesas; devuelve cuántas veces se ha llamado a `pactl`. */
async function asentar(vueltas = 20) {
  const antes = ejecutados.length
  for (let i = 0; i < vueltas; i++) { vencer(); await turno() }
  return ejecutados.length - antes
}

test("una captura de sistema no enciende el aviso, ni mientras se consulta", async () => {
  sistema.responder = () => JSON.stringify([{ index: 10, source: 5, properties: { "stream.capture.sink": "true" } }])
  capturas = [captura(10)]
  sync()
  assert.equal(visible, false, "esperando el veredicto no parpadea")
  assert.equal(await asentar(), 1)
  assert.equal(visible, false)
})

test("si `pactl` falla, el micro se avisa y no se reintenta en bucle", async () => {
  sistema.responder = () => { throw new Error("Connection failure") }
  capturas = [captura(20)]
  sync()
  assert.equal(await asentar(), 1)
  assert.equal(visible, true)
})

test("con una salida ilegible (formato nuevo, decimales con coma) también avisa", async () => {
  sistema.responder = () => '[{"index": 30, "balance": 0,00}]'
  capturas = [captura(30)]
  sync()
  assert.equal(await asentar(), 1)
  assert.equal(visible, true)
})

test("una captura que `pactl` no lista cuenta como micro y no se vuelve a preguntar por ella", async () => {
  sistema.responder = () => "[]"
  capturas = [captura(40)]
  sync()
  assert.equal(await asentar(), 1)
  assert.equal(visible, true)
  sync()
  assert.equal(await asentar(), 0)
})

test("una captura que aparece con la consulta en vuelo se pregunta después", async () => {
  let responder!: (json: string) => void
  sistema.responder = () => new Promise<string>((r) => { responder = r })
  capturas = [captura(50)]
  sync()
  assert.equal(await asentar(3), 1)
  capturas = [captura(50), captura(51)]
  sync()
  const salida = (n: number) => ({ index: n, source: 5, properties: { "stream.capture.sink": "true" } })
  responder(JSON.stringify([salida(50)]))
  sistema.responder = () => JSON.stringify([salida(50), salida(51)])
  assert.equal(await asentar(), 1)
  assert.equal(o.origenCapturas.get().get(51), "sistema")
  assert.equal(visible, false)
})
