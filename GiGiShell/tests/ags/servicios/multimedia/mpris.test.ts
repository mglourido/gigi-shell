// La lista única de reproductores que consumen la barra, Quick Settings y Orion.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular, turno } from "../energia/_falsos.ts"

const PLAYING = 0, PAUSED = 1, STOPPED = 2
function crearReproductor(bus: string, datos: Record<string, unknown> = {}) {
  const manejadores = new Map<number, (o: unknown, p: unknown) => void>()
  let n = 1
  const meta: Record<string, string> = {}
  return {
    bus_name: `org.mpris.MediaPlayer2.${bus}`,
    title: "", artist: "", trackid: "", cover_art: "", art_url: "", playback_status: STOPPED as number,
    meta,
    ...datos,
    manejadores,
    get_meta: (k: string) => (k in meta ? { deep_unpack: () => meta[k] } : null),
    connect(_s: string, cb: (o: unknown, p: unknown) => void) { manejadores.set(n, cb); return n++ },
    disconnect(m: number) { manejadores.delete(m) },
    cambiar(cambios: Record<string, unknown>, propiedad = "title") {
      Object.assign(this, cambios)
      for (const cb of [...manejadores.values()]) cb(this, { name: propiedad })
    },
  }
}

const senales = new Map<string, () => void>()
const mpris = {
  players: [] as ReturnType<typeof crearReproductor>[],
  connect: (s: string, cb: () => void) => senales.set(s, cb),
}
const descargas = new Map<string, (ruta: string) => void>()
simular({
  "gi://AstalMpris": {
    default: { get_default: () => mpris, PlaybackStatus: { PLAYING, PAUSED, STOPPED } },
  },
  ags: { createState },
  "./cacheCaratulas": {
    programarLimpiezaCacheCaratulas: () => {},
    registrarCaratulaLocal: () => {},
    resolverCaratulaRemota: (url: string) => new Promise<string>((r) => descargas.set(url, r)),
  },
})
const m = await import("../../../../ags/servicios/multimedia/mpris.ts")

function poner(...reproductores: ReturnType<typeof crearReproductor>[]) {
  mpris.players = reproductores
  senales.get("player-added")!()
}
beforeEach(() => poner())

test("fuera el espejo de playerctld y el Spotify ocioso, que reaparece al sonar", () => {
  const spotify = crearReproductor("spotify")
  const espejo = crearReproductor("playerctld", { title: "Canción", playback_status: PLAYING })
  const vlc = crearReproductor("vlc")
  poner(spotify, espejo, vlc)
  assert.deepEqual(m.reproductoresMultimedia.get(), [vlc])
  assert.equal(m.estadoSpotify.get(), null)
  spotify.cambiar({ title: "Canción", artist: "Grupo", trackid: "/com/spotify/track/x", playback_status: PLAYING })
  assert.deepEqual(m.reproductoresMultimedia.get(), [spotify, vlc])
  assert.equal(m.estadoSpotify.get()?.titulo, "Canción")
  assert.equal(m.estadoSpotify.get()?.reproduciendo, true)
})

test("un anuncio no enseña el título ni el artista que publique", () => {
  const spotify = crearReproductor("spotify", {
    title: "Compra ya", artist: "Marca", trackid: "/com/spotify/ad/1", playback_status: PLAYING,
  })
  poner(spotify)
  const e = m.estadoSpotify.get()!
  assert.deepEqual([e.titulo, e.artista, e.esAnuncio], ["Anuncio · 1", "", true])
})

test("metadatos vacíos no dejan huecos, y la posición no republica nada", () => {
  const vlc = crearReproductor("vlc", { playback_status: PAUSED })
  poner(vlc)
  const e = m.obtenerEstadoReproductor(vlc)!
  assert.deepEqual([e.titulo, e.artista, e.reproduciendo], ["Sin título", "Artista desconocido", false])
  const antes = m.revisionMultimedia.get()
  vlc.cambiar({}, "position")
  assert.equal(m.revisionMultimedia.get(), antes)
})

test("la carátula que llega tarde de la pista anterior se descarta", async () => {
  const vlc = crearReproductor("vlc", { art_url: "https://ejemplo.invalid/1.jpg" })
  poner(vlc)
  vlc.cambiar({ art_url: "https://ejemplo.invalid/2.jpg" })
  descargas.get("https://ejemplo.invalid/2.jpg")!("/cache/2.jpg")
  descargas.get("https://ejemplo.invalid/1.jpg")!("/cache/1.jpg")
  await turno()
  assert.equal(m.obtenerEstadoReproductor(vlc)!.caratula, "/cache/2.jpg")
})

test("sin carátula publicada, la saca de la URL de YouTube", () => {
  const firefox = crearReproductor("firefox")
  firefox.meta["xesam:url"] = "https://youtu.be/AbCdEf_123-"
  poner(firefox)
  assert.equal(m.obtenerEstadoReproductor(firefox)!.origenCaratula, "https://i.ytimg.com/vi/AbCdEf_123-/hqdefault.jpg")
})

test("al cerrarse un reproductor se suelta su señal", () => {
  const vlc = crearReproductor("vlc")
  poner(vlc)
  poner()
  assert.equal(vlc.manejadores.size, 0)
  assert.equal(m.obtenerEstadoReproductor(vlc), null)
})
