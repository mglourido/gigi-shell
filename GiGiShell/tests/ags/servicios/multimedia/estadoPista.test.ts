// Reglas sobre lo que publican los reproductores MPRIS.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  ContadorAnuncios, esEspejoPlayerctld, esReproductorSpotify, esSpotifyOcioso, obtenerMiniaturaYoutube,
} from "../../../../ags/servicios/multimedia/estadoPista.ts"

test("los anuncios se numeran por pista distinta y el contador vuelve a cero con música", () => {
  const c = new ContadorAnuncios()
  assert.equal(c.actualizar("/com/spotify/ad/a1").indice, 1)
  assert.equal(c.actualizar("/com/spotify/ad/a1").indice, 1)
  assert.equal(c.actualizar("spotify:ad:a2").indice, 2)
  assert.deepEqual(c.actualizar("/com/spotify/track/x"), { esAnuncio: false, indice: 0 })
  assert.equal(c.actualizar("/com/spotify/ad/a1").indice, 1)
  assert.equal(c.actualizar(undefined).esAnuncio, false)
})

test("solo el nombre exacto de playerctld es un espejo", () => {
  assert.equal(esEspejoPlayerctld({ bus_name: "org.mpris.MediaPlayer2.playerctld" }), true)
  assert.equal(esEspejoPlayerctld({ bus_name: "org.mpris.MediaPlayer2.playerctld2" }), false)
  assert.equal(esEspejoPlayerctld(null), false)
})

test("Spotify ocioso: parado y sin nada cargado, y solo Spotify", () => {
  const spotify = { bus_name: "org.mpris.MediaPlayer2.spotify", playback_status: 2, title: "", trackid: "" }
  assert.equal(esSpotifyOcioso(spotify), true)
  assert.equal(esSpotifyOcioso({ ...spotify, title: "Canción" }), false)
  assert.equal(esSpotifyOcioso({ ...spotify, trackid: "/track/x" }), false)
  assert.equal(esSpotifyOcioso({ ...spotify, playback_status: 1 }), false)
  assert.equal(esSpotifyOcioso({ ...spotify, bus_name: "org.mpris.MediaPlayer2.vlc" }), false)
})

test("miniatura de YouTube desde las formas habituales de URL", () => {
  const esperada = "https://i.ytimg.com/vi/AbCdEf_123-/hqdefault.jpg"
  for (const url of [
    "https://www.youtube.com/watch?v=AbCdEf_123-&t=3", "https://youtu.be/AbCdEf_123-",
    "https://www.youtube.com/shorts/AbCdEf_123-", "https://www.youtube.com/embed/AbCdEf_123-",
  ]) assert.equal(obtenerMiniaturaYoutube(url), esperada, url)
  assert.equal(obtenerMiniaturaYoutube("https://ejemplo.invalid/video"), "")
  assert.equal(obtenerMiniaturaYoutube(null), "")
})

test("Spotify se reconoce por su nombre de bus, también las instancias", () => {
  assert.equal(esReproductorSpotify({ bus_name: "org.mpris.MediaPlayer2.Spotify.instance3" }), true)
  assert.equal(esReproductorSpotify({ bus_name: "org.mpris.MediaPlayer2.vlc" }), false)
  assert.equal(esReproductorSpotify(null), false)
})
