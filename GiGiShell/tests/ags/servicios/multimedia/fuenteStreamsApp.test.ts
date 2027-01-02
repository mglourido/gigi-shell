import assert from "node:assert/strict"
import test from "node:test"
import { simular } from "../energia/_falsos.ts"

const streams: any[] = [{ id: "uno", volume: 0.4 }]
const llamadas: unknown[][] = []
const audio = {
  get_streams: () => streams,
  connect: (senal: string, callback: () => void) => { llamadas.push(["connect", senal, callback]); return 17 },
  disconnect: (id: number) => llamadas.push(["disconnect", id]),
}
simular({ "gi://AstalWp": { default: { get_default: () => ({ audio }) } } })
const fuente = await import("../../../../ags/servicios/multimedia/fuenteStreamsApp.ts")

test("la fuente traduce el acceso AstalWp y expone el contrato mínimo", () => {
  const streamsApp = fuente.obtenerFuenteStreamsApp()!
  assert.deepEqual(streamsApp.obtenerStreams(), streams)
  const callback = () => {}
  assert.equal(streamsApp.conectar("stream-added", callback), 17)
  streamsApp.desconectar(17)
  assert.deepEqual(llamadas.map(([accion, valor]) => [accion, valor]), [
    ["connect", "stream-added"], ["disconnect", 17],
  ])
})

test("sin Audio de AstalWp la fuente es null y la interfaz conserva una lista vacía", () => {
  assert.equal(fuente.crearFuenteStreamsApp(null), null)
  const sinStreams = fuente.crearFuenteStreamsApp({ ...audio, get_streams: () => null })!
  assert.deepEqual(sinStreams.obtenerStreams(), [])
})
