import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, relojes, simular, sistema, turno, vencer } from "../energia/_falsos.ts"

const llamadas: string[] = []
const reproductor = {
  identity: "Spotify", trackid: "spotify:track:0123456789abcdefABCDEF", can_control: true,
  play_pause: () => llamadas.push("pausa"),
  open_uri: () => llamadas.push("abrir"),
}
let transferir = async (): Promise<string> => "denied"
const [estadoSpotify, poner] = createState({ reproductor, reproduciendo: true })
simular({
  "gi://GLib": { default: GLib },
  "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => [] }) } },
  "gi://Gio": { default: {} },
  "ags/process": { execAsync },
  "../multimedia/mpris": { estadoSpotify },
  "./SpotifyService": { transferToThisDevice: () => { llamadas.push("transferir"); return transferir() } },
})
const { crearAccionesReproduccionSpotify } = await import("../../../../ags/servicios/spotify/reproduccion.ts")

const nodo = (nombre: string) => ({
  info: { state: "running", props: { "media.class": "Stream/Output/Audio", "application.name": nombre } },
})

beforeEach(() => {
  llamadas.length = 0
  ejecutados.length = 0
  relojes.clear()
  transferir = async () => "denied"
  poner({ reproductor, reproduciendo: true })
})

test("reconoce el stream del reproductor con la identidad compartida", async () => {
  sistema.responder = () => JSON.stringify([nodo("Spotify")])
  await crearAccionesReproduccionSpotify().alternar()
  assert.deepEqual(llamadas, ["pausa"])
  assert.deepEqual(ejecutados, [["pw-dump"]])
})

test("un nombre parecido de otro reproductor no evita que Spotify Connect transfiera", async () => {
  sistema.responder = () => JSON.stringify([nodo("NotSpotify")])
  const acciones = crearAccionesReproduccionSpotify()
  const resultado = acciones.alternar()
  await turno()
  vencer()
  await resultado
  assert.deepEqual(llamadas, ["transferir", "pausa"])
})

test("al desmontar durante la espera se cancela la acción pendiente", async () => {
  sistema.responder = () => "[]"
  const acciones = crearAccionesReproduccionSpotify()
  const resultado = acciones.alternar()
  await turno()
  assert.equal(relojes.size, 1)
  acciones.cerrar()
  await resultado
  assert.equal(relojes.size, 0)
  assert.deepEqual(llamadas, [])
})

test("con una transferencia sin responder se puede reanudar, y su fallo tardío no la pausa", async () => {
  sistema.responder = () => "[]"
  let responder!: (r: string) => void
  transferir = () => new Promise((r) => { responder = r })
  const acciones = crearAccionesReproduccionSpotify()
  const resultado = acciones.alternar()
  await turno()
  vencer()
  await turno()
  await acciones.alternar()
  assert.deepEqual(llamadas, ["transferir"], "sonando fuera, otro clic no repite la transferencia")
  poner({ reproductor, reproduciendo: false })
  await acciones.alternar()
  assert.deepEqual(llamadas, ["transferir", "pausa"])
  poner({ reproductor, reproduciendo: true })
  responder("unavailable")
  await resultado
  assert.deepEqual(llamadas, ["transferir", "pausa"])
})

test("sonando en el móvil, si no se puede traer aquí se pausa y nunca se reabre la pista", async () => {
  sistema.responder = () => "[]"
  for (const [resultado, esperado] of [
    ["unavailable", ["transferir", "pausa"]], ["denied", ["transferir", "pausa"]],
    ["no-device", ["transferir", "pausa"]], ["ok", ["transferir"]],
  ] as const) {
    llamadas.length = 0
    transferir = async () => resultado
    const accion = crearAccionesReproduccionSpotify().alternar()
    await turno()
    vencer()
    await accion
    assert.deepEqual(llamadas, esperado, resultado)
  }
})

test("si el móvil se pausa mientras falla la transferencia, no se reanuda", async () => {
  sistema.responder = () => "[]"
  transferir = async () => { poner({ reproductor, reproduciendo: false }); return "unavailable" }
  const accion = crearAccionesReproduccionSpotify().alternar()
  await turno()
  vencer()
  await accion
  assert.deepEqual(llamadas, ["transferir"])
})
