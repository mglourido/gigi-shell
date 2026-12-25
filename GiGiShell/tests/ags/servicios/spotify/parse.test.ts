// Identificadores de pista tal como llegan por MPRIS y caducidad del access token.
import { test } from "node:test"
import assert from "node:assert/strict"
import { isAd, parseTrackId, tokenExpired } from "../../../../ags/servicios/spotify/parse.ts"

const ID = "0123456789abcdefABCDEF"

test("saca el id de las tres formas en que aparece", () => {
  for (const t of [`/com/spotify/track/${ID}`, `spotify:track:${ID}`, `https://open.spotify.com/track/${ID}?si=1`]) {
    assert.equal(parseTrackId(t), ID, t)
  }
})

test("anuncios, pistas locales y basura no dan id", () => {
  for (const t of ["/com/spotify/ad/abc", "spotify:ad:000", "/org/mpris/MediaPlayer2/TrackList/NoTrack",
    "spotify:track:corto", "spotify:local:a:b:c:1", "", null, undefined]) {
    assert.equal(parseTrackId(t), null, String(t))
  }
  assert.equal(isAd("/com/spotify/ad/abc"), true)
  assert.equal(isAd("/com/spotify/track/ad"), false)
})

test("el token caduca 30 s antes de su hora", () => {
  assert.equal(tokenExpired(1000, 969_999), false)
  assert.equal(tokenExpired(1000, 970_000), true)
})
