// El reproductor de la barra: clic pausa o trae el audio a este equipo, clic derecho enfoca Spotify,
// y al desmontar no queda ninguna espera pendiente.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, textos, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { ejecutados, relojes, sistema, turno, vencer } from "../../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../../_dobles.ts"

const reproductor: any = { title: "Canción", artist: "Grupo", trackid: "abc", can_control: true,
  play_pause: espia("play_pause"), open_uri: espia("open_uri") }
const [estado, poner] = createState(null as any)
let resultado = "ok"
let cliente: { address: string } | null = { address: "55aa" }

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/multimedia/spotify/ReproduccionSpotify.tsx", {
  dobles: {
    "ags/gtk4": { Gdk: { BUTTON_SECONDARY: 3 } },
    "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => [] }) } },
    "ags/servicios/multimedia/mediaClient": { findMediaClient: () => cliente },
    "ags/servicios/multimedia/mpris": { estadoSpotify: estado },
    "ags/servicios/spotify/parse": { parseTrackId: (s: string) => s },
    "ags/servicios/spotify/SpotifyService": { transferToThisDevice: espia("traer", () => Promise.resolve(resultado)) },
    "ags/modulos/barra/multimedia/spotify/AuraCaratulaSpotify": {
      crearAuraCaratulaSpotify: () => ({ widget: widget("aura"), animar() {} }),
    },
    "ags/modulos/ajustes/preferences": { colorBarrasSpotify: createState("rgb")[0], portadaSpotifyEnabled: createState(true)[0] },
  },
})

const sonando = (reproduciendo = true) =>
  ({ reproductor, reproduciendo, titulo: "Canción", artista: "Grupo", caratula: "", esAnuncio: false })
const audio = (local: boolean) => {
  sistema.responder = (argv) => argv[0] === "pw-dump"
    ? JSON.stringify(local ? [{ info: { state: "running", props: { "media.class": "Stream/Output/Audio", "application.name": "spotify" } } }] : [])
    : ""
}
const asentar = async () => { for (let i = 0; i < 12; i++) { await turno(); vencer() } }

function montar() {
  relojes.clear()
  ejecutados.length = 0
  const w = m.default({ visibilidad: {} })
  const contenido = w.llamadas.find(([n]: [string]) => n === "add_overlay")![1][0]
  const [izquierdo, derecho] = deTipo(contenido, "Gtk.GestureClick")
  anotado()
  return { w, contenido, clic: () => izquierdo.props.onReleased(), derecho: () => derecho.props.onReleased() }
}
const hechos = () => anotado().map((a) => a[0])

test("solo se ve con algo sonando y enseña título y artista", { skip: sinAgs }, () => {
  poner(null)
  const t = montar()
  assert.equal(t.w.props.visible(), false)
  poner(sonando())
  assert.equal(t.w.props.visible(), true)
  assert.deepEqual(textos(t.contenido, false).slice(0, 2), ["Canción", "Grupo"])
  assert.ok(t.w.props.cssClasses().includes("rgb"))
  desmontar()
})

test("clic: en pausa reanuda; sonando aquí, pausa", { skip: sinAgs }, async () => {
  poner(sonando(false))
  const t = montar()
  t.clic()
  assert.deepEqual(hechos(), ["play_pause"])
  poner(sonando())
  audio(true)
  t.clic()
  await asentar()
  assert.deepEqual(hechos(), ["play_pause"])
  desmontar()
})

test("clic sonando en otro equipo trae el audio; si la API no puede, abre la pista o avisa", { skip: sinAgs }, async () => {
  poner(sonando())
  audio(false)
  const t = montar()
  const pulsar = async (r: string) => { resultado = r; ejecutados.length = 0; t.clic(); await asentar(); return hechos() }
  assert.deepEqual(await pulsar("ok"), ["traer"])
  assert.deepEqual(await pulsar("denied"), ["traer", "open_uri"])
  assert.equal(ejecutados.filter((a) => a[0] === "notify-send").length, 0)
  assert.deepEqual(await pulsar("no-device"), ["traer"])
  const aviso = ejecutados.find((a) => a[0] === "notify-send")!
  assert.match(aviso.at(-1)!, /no aparece como dispositivo/)
  desmontar()
})

test("clic derecho enfoca la ventana de Spotify, y sin ventana no hace nada", { skip: sinAgs }, () => {
  poner(sonando())
  const t = montar()
  t.derecho()
  assert.deepEqual(ejecutados, [["hyprctl", "dispatch", "hl.dsp.focus({window='address:0x55aa'})"]])
  cliente = null
  ejecutados.length = 0
  t.derecho()
  assert.deepEqual(ejecutados, [])
  cliente = { address: "55aa" }
  desmontar()
})

test("desmontar con una comprobación a medias no toca el reproductor", { skip: sinAgs }, async () => {
  poner(sonando())
  audio(false)
  const t = montar()
  t.clic()
  for (let i = 0; i < 4; i++) await turno()
  assert.equal(relojes.size, 1, "espera antes de volver a mirar")
  desmontar()
  assert.equal(relojes.size, 0)
  await asentar()
  assert.deepEqual(hechos(), [])
})
