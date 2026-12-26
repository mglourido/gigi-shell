import { test } from "node:test"
import assert from "node:assert/strict"
import {
  anfitrionEnLinaje, candidatosApp, candidatosPresentacion, claveApp, limpiarNombreApp, motorEmbebido, nombreCasaConJuego, nombreCrudoApp,
  normalizarNombreJuego,
  pidDeProps,
} from "../../../../ags/servicios/multimedia/identidadApps.ts"

// Props reales del stream de Steam (pw-dump, nodo Stream/Output/Audio de steamwebhelper).
const steam = {
  "application.name": "Chromium",
  "application.process.binary": "steamwebhelper",
  "application.process.id": 187020,
  "node.name": "Chromium",
  "media.name": "Playback",
}

test("Steam (CEF) se reconoce como motor empotrado y no deja «chromium» entre los candidatos visibles", () => {
  assert.equal(motorEmbebido(steam), "chromium")
  assert.deepEqual(candidatosPresentacion(steam), ["steamwebhelper"])
  assert.equal(nombreCrudoApp(steam), "Steamwebhelper")
})

test("la identidad no cambia: claveApp y candidatosApp siguen como estaban", () => {
  assert.equal(claveApp(steam), "steamwebhelper")
  assert.deepEqual(candidatosApp(steam), ["steamwebhelper", "chromium"])
})

test("el navegador Chromium de verdad no es motor empotrado", () => {
  const chromium = { "application.name": "Chromium", "application.process.binary": "chromium", "node.name": "Chromium" }
  assert.equal(motorEmbebido(chromium), null)
  assert.deepEqual(candidatosPresentacion(chromium), candidatosApp(chromium))
  assert.equal(nombreCrudoApp(chromium), "Chromium")
})

test("con sufijo de rol también cuenta (`Chromium input` de la captura)", () => {
  const p = { "application.name": "Chromium input", "application.process.binary": "steamwebhelper" }
  assert.equal(motorEmbebido(p), "chromium")
  assert.deepEqual(candidatosPresentacion(p), ["steamwebhelper"])
})

test("sin binario no se puede afirmar nada: se deja como estaba", () => {
  const p = { "application.name": "Chromium", "node.name": "Chromium" }
  assert.equal(motorEmbebido(p), null)
  assert.equal(nombreCrudoApp(p), "Chromium")
})

test("una app con nombre propio no se toca", () => {
  const spotify = { "application.name": "Spotify", "application.process.binary": "spotify", "node.name": "spotify" }
  assert.equal(motorEmbebido(spotify), null)
  assert.equal(nombreCrudoApp(spotify), "Spotify")
})

test("el anfitrión es el primer antepasado con otro binario, y no se sube más", () => {
  assert.equal(
    anfitrionEnLinaje("steamwebhelper", ["steamwebhelper", "steamwebhelper", "steam", "pv-adverb", "bash"]),
    "steam",
  )
  assert.equal(anfitrionEnLinaje("steamwebhelper", ["steamwebhelper", "steamwebhelper"]), null)
  // Un hueco (proceso ilegible) corta: no se salta a lo que haya detrás.
  assert.equal(anfitrionEnLinaje("steamwebhelper", ["steamwebhelper", null, "steam"]), null)
})

test("el PID del stream llega como número o como cadena; lo demás no vale", () => {
  assert.equal(pidDeProps({ "application.process.id": "421" }), 421)
  assert.equal(pidDeProps({ "application.process.id": 421 }), 421)
  for (const id of ["", "x", 0, -1, undefined]) assert.equal(pidDeProps({ "application.process.id": id }), null)
})

test("un juego se reconoce por el principio de su nombre, con un mínimo de letras", () => {
  assert.equal(nombreCasaConJuego("Hollow Knight", [null, "hollow_knight.x86_64"]), true)
  assert.equal(nombreCasaConJuego("ark", ["ARK: Survival"]), false)
  assert.equal(nombreCasaConJuego("Firefox", ["Hollow Knight", ""]), false)
})

test("el nombre visible pierde el ruido de PipeWire; el de juego se reduce a letras y cifras", () => {
  assert.equal(limpiarNombreApp(" Mi App Playback [1234] "), "Mi App")
  assert.equal(limpiarNombreApp("Grabadora de entrada"), "Grabadora de")
  assert.equal(limpiarNombreApp("Playback"), "Playback")
  assert.equal(limpiarNombreApp(null), "")
  assert.equal(normalizarNombreJuego("Rocket League®"), "rocketleague")
  assert.equal(normalizarNombreJuego(undefined), "")
})
