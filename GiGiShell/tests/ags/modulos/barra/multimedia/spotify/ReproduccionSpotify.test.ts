// El reproductor de la barra: clic reanuda o pausa donde suene, clic derecho enfoca Spotify.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, textos, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { ejecutados } from "../../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../../_dobles.ts"

const reproductor: any = { title: "Canción", artist: "Grupo", trackid: "abc", can_control: true,
  play_pause: espia("play_pause"), open_uri: espia("open_uri") }
const [estado, poner] = createState(null as any)
let cliente: { address: string } | null = { address: "55aa" }

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/multimedia/spotify/ReproduccionSpotify.tsx", {
  dobles: {
    "ags/gtk4": { Gdk: { BUTTON_SECONDARY: 3 } },
    "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => [] }) } },
    "ags/servicios/multimedia/mediaClient": { findMediaClient: () => cliente },
    "ags/servicios/multimedia/mpris": { estadoSpotify: estado },
    "ags/modulos/barra/multimedia/spotify/AuraCaratulaSpotify": {
      crearAuraCaratulaSpotify: () => ({ widget: widget("aura"), animar() {} }),
    },
    "ags/modulos/ajustes/preferences": { colorBarrasSpotify: createState("rgb")[0], portadaSpotifyEnabled: createState(true)[0] },
  },
})

const sonando = (reproduciendo = true) =>
  ({ reproductor, reproduciendo, titulo: "Canción", artista: "Grupo", caratula: "", esAnuncio: false })
function montar() {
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

test("clic: play/pausa por MPRIS, sin mirar dónde suena ni mover el audio", { skip: sinAgs }, () => {
  const t = montar()
  for (const reproduciendo of [false, true]) {
    poner(sonando(reproduciendo))
    t.clic()
    assert.deepEqual(hechos(), ["play_pause"])
  }
  assert.deepEqual(ejecutados, [], "ni pw-dump ni la API de Spotify")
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
