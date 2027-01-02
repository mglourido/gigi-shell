import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const llamadas: string[][] = []
const llamadasBus: unknown[][] = []
let fallarBus = false
let fallarMetodo = false
let falloPlayerctl: Error | null = null
let respuesta = ""
const Gio = {
  BusType: { SESSION: 1 },
  DBusCallFlags: { NONE: 0 },
  bus_get_sync: (...args: unknown[]) => {
    llamadasBus.push(args)
    if (fallarBus) throw new Error("sin bus")
    return { call_sync: (...llamada: unknown[]) => {
      llamadasBus.push(llamada)
      if (fallarMetodo) throw new Error("reproductor cerrado")
    } }
  },
}
simular({
  "ags/process": { execAsync: async (argv: string[]) => {
    llamadas.push(argv)
    if (falloPlayerctl) throw falloPlayerctl
    return respuesta
  } },
  "gi://Gio": { default: Gio },
})

const { alternarReproduccion, cambiarPista, leerDuracionPublicada, fijarPosicion, prepararDuracionFirefox } =
  await import("../../../../ags/servicios/multimedia/controlReproductor.ts")

beforeEach(() => {
  llamadas.length = 0
  llamadasBus.length = 0
  fallarBus = false
  fallarMetodo = false
  falloPlayerctl = null
  respuesta = ""
})

test("playerctl recibe el nombre MPRIS limpio y no corre con un bus vacío", async () => {
  await cambiarPista("org.mpris.MediaPlayer2.firefox.instance123", "next")
  assert.deepEqual(llamadas, [["playerctl", "-p", "firefox.instance123", "next"]])
  await cambiarPista("", "previous")
  assert.deepEqual(llamadas, [["playerctl", "-p", "firefox.instance123", "next"]])

  respuesta = "251000000"
  assert.equal(await leerDuracionPublicada("org.mpris.MediaPlayer2.spotify"), "251000000")
  assert.deepEqual(llamadas[1], ["playerctl", "-p", "spotify", "metadata", "mpris:length"])

  falloPlayerctl = new Error("sin reproductor")
  await assert.rejects(cambiarPista("org.mpris.MediaPlayer2.spotify", "next"), /sin reproductor/)
})

test("los controles de MPRIS toleran reproductores cerrados o posiciones no escribibles", () => {
  let alternancias = 0
  alternarReproduccion({ play_pause: () => { alternancias++ } })
  alternarReproduccion({ play_pause: () => { throw new Error("cerrado") } })
  alternarReproduccion(null)
  assert.equal(alternancias, 1)

  const writable = { position: 0 }
  assert.equal(fijarPosicion(writable, 12.5), true)
  assert.equal(writable.position, 12.5)
  const readonly = { set position(_valor: number) { throw new Error("cerrado") } } as { position: number }
  assert.equal(fijarPosicion(readonly, 2), false)
})

test("Firefox recibe Pause y Play por MPRIS; un bus que falla se informa como no preparado", () => {
  assert.equal(prepararDuracionFirefox("org.mpris.MediaPlayer2.firefox"), true)
  assert.deepEqual(llamadasBus, [
    [Gio.BusType.SESSION, null],
    ["org.mpris.MediaPlayer2.firefox", "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", "Pause", null, null, Gio.DBusCallFlags.NONE, 500, null],
    ["org.mpris.MediaPlayer2.firefox", "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", "Play", null, null, Gio.DBusCallFlags.NONE, 500, null],
  ])

  fallarBus = true
  assert.equal(prepararDuracionFirefox("org.mpris.MediaPlayer2.firefox"), false)

  fallarBus = false
  fallarMetodo = true
  assert.equal(prepararDuracionFirefox("org.mpris.MediaPlayer2.firefox"), false, "también tolera que Firefox desaparezca durante Pause")
})
