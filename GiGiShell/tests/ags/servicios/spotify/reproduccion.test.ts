import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, relojes, simular, sistema, turno, vencer } from "../energia/_falsos.ts"

const llamadas: string[] = []
const reproductor = {
  identity: "Spotify", trackid: "spotify:track:0123456789abcdefABCDEF", can_control: true,
  play_pause: () => llamadas.push("pausa"),
  open_uri: () => llamadas.push("abrir"),
}
const [estadoSpotify, poner] = createState({ reproductor, reproduciendo: true })
simular({
  "gi://GLib": { default: GLib },
  "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => [] }) } },
  "ags/process": { execAsync },
  "../multimedia/mpris": { estadoSpotify },
  "./SpotifyService": { transferToThisDevice: async () => { llamadas.push("transferir"); return "denied" } },
})
const { crearAccionesReproduccionSpotify } = await import("../../../../ags/servicios/spotify/reproduccion.ts")

const nodo = (nombre: string) => ({
  info: { state: "running", props: { "media.class": "Stream/Output/Audio", "application.name": nombre } },
})

beforeEach(() => {
  llamadas.length = 0
  ejecutados.length = 0
  relojes.clear()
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
  assert.deepEqual(llamadas, ["transferir", "abrir"])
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
