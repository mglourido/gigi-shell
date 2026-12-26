// Qué streams de PipeWire son de un reproductor MPRIS (volumen por app y onda de Spotify).
import { test } from "node:test"
import assert from "node:assert/strict"
import { clavesReproductor, pidDeBus, streamEsDeJuego, streamEsDeReproductor } from "../../../../ags/servicios/multimedia/streamDeReproductor.ts"

const stream = (binario: string, pid = 0) => ({ "application.process.binary": binario, "application.process.id": pid })

test("por nombre: igual o prefijo con separador, nunca una subcadena suelta", () => {
  assert.equal(streamEsDeReproductor(stream("spotify"), { entry: "spotify.desktop" }), true)
  assert.equal(streamEsDeReproductor(stream("spotify-client"), { identity: "Spotify" }), true)
  assert.equal(streamEsDeReproductor(stream("brave"), { entry: "brave-browser" }), true)
  assert.equal(streamEsDeReproductor(stream("steam"), { entry: "st" }), false)
  assert.equal(streamEsDeReproductor(stream("steamwebhelper"), { entry: "steam" }), false)
  assert.equal(streamEsDeReproductor(null, { entry: "spotify" }), false)
  assert.equal(streamEsDeReproductor(stream("mpv"), {}), false)
})

test("el PID del bus afirma, pero que no coincida no descarta", () => {
  const r = { busName: "org.mpris.MediaPlayer2.chromium.instance4321" }
  assert.equal(streamEsDeReproductor(stream("otra", 4321), r), true)
  assert.equal(streamEsDeReproductor(stream("chromium", 1), r), true)
  assert.equal(streamEsDeReproductor(stream("otra", 1), r), false)
})

test("un juego casa por PID de su ventana o por nombre", () => {
  assert.equal(streamEsDeJuego(stream("wine64-preloader", 55), { pid: 55, claves: [] }), true)
  assert.equal(streamEsDeJuego(stream("hollow_knight", 56), { pid: 55, claves: ["hollow", null] }), true)
  assert.equal(streamEsDeJuego(stream("discord", 56), { pid: null, claves: ["juego"] }), false)
})

test("de un reproductor salen las claves por las que casar y, a veces, su PID", () => {
  assert.deepEqual(clavesReproductor({ entry: "brave.desktop", busName: "org.mpris.MediaPlayer2.brave.instance77", identity: "Mi Brave" }),
    ["brave", "mi brave", "mi-brave"])
  assert.deepEqual(clavesReproductor({}), [])
  assert.equal(pidDeBus("org.mpris.MediaPlayer2.chromium.instance4321"), 4321)
  assert.equal(pidDeBus("org.mpris.MediaPlayer2.firefox.instance_1_99"), 99)
  assert.deepEqual([pidDeBus("org.mpris.MediaPlayer2.spotify"), pidDeBus(null), pidDeBus("x.instance0")], [null, null, null])
})
