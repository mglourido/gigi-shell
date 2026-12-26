// La onda, el aura y la carátula de la barra: cuándo consumen (reloj de frames y captura de audio),
// cuándo dejan de hacerlo y que al desmontar no quede nada.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, creados, emitir } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar, emisor } from "../../../_dobles.ts"

const estado = <T>(inicial: T) => { const [leer, poner] = createState(inicial); return Object.assign(leer, { poner }) }
const spotify = estado(null as any)
const visible = estado(true)
const color = estado("rgb")
const suspendido = estado(false)
const juego = estado(null as any)
const auraActiva = estado(true)
const portada = estado(true)
const caratula = estado("")
let capturas = 0

let onda: any, aura: any, portadaCompacta: any
if (!sinAgs) {
  const ruta = "ags/modulos/barra/multimedia/spotify"
  const dobles = {
    "gi://GdkPixbuf": { default: { InterpType: {}, Pixbuf: {
      get_file_info: (r: string) => r.includes("rota") ? [null, 0, 0] : [{}, 640, 640],
      new_from_file_at_scale: (r: string, w: number, h: number) => ({ r, w, h, scale_simple: (a: number, b: number) => ({ r, w: a, h: b }) }),
      new_from_file: (r: string) => ({ r, scale_simple: (a: number, b: number) => ({ r, w: a, h: b }) }),
    } } },
    "ags/gtk4": { Gdk: { Texture: { new_for_pixbuf: (p: unknown) => p } } },
    "ags/servicios/multimedia/mpris": { estadoSpotify: spotify },
    "ags/modulos/ajustes/preferences": { colorBarrasSpotify: color, auraCaratulaSpotify: auraActiva },
    "ags/servicios/energia/powerState": { powerSaveActive: estado(false), spectrumSuspended: suspendido },
    "ags/servicios/juegos/registro": { clienteJuegoEnFoco: juego },
    "ags/servicios/multimedia/espectro": {
      espectroDisponible: true, espectroConSenal: estado(false), nivelesEspectro: estado([] as number[]),
      adquirirEspectro: () => { capturas++; return () => { capturas-- } },
    },
    "ags/servicios/pantalla/fps": { topeFps: (n: number) => n },
    "ags/servicios/multimedia/colorCaratula": { paletaDeCaratula: () => [[200, 10, 10]] },
  }
  onda = await cargarTsx(`${ruta}/OndaSpotify.tsx`, { dobles })
  aura = await cargarTsx(`${ruta}/AuraCaratulaSpotify.tsx`, { dobles })
  portadaCompacta = await cargarTsx(`${ruta}/CaratulaCompacta.tsx`, { dobles })
}

const veces = (w: any, nombre: string) => w.llamadas.filter(([n]: [string]) => n === nombre).length

test("la onda solo pide frames y audio mientras suena y la barra se ve", { skip: sinAgs }, () => {
  spotify.poner({ reproduciendo: false })
  let ticks = 0
  const w = onda.default({ visibilidad: { visible } })
  w.add_tick_callback = () => ++ticks
  assert.equal(capturas, 0)
  spotify.poner({ reproduciendo: true })
  assert.deepEqual([ticks, capturas], [1, 1])
  juego.poner({})
  assert.equal(capturas, 0, "con un juego en foco no se captura")
  juego.poner(null)
  suspendido.poner(true)
  assert.equal(capturas, 0, "ni en ahorro si se pidió")
  suspendido.poner(false)
  visible.poner(false)
  assert.equal(capturas, 0)
  assert.equal(veces(w, "remove_tick_callback"), 1)
  visible.poner(true)
  assert.deepEqual([ticks, capturas], [2, 1])
  desmontar()
  assert.equal(capturas, 0)
  assert.equal(veces(w, "remove_tick_callback"), 2)
  spotify.poner({ reproduciendo: false })
  spotify.poner({ reproduciendo: true })
  assert.equal(capturas, 0, "desmontada no vuelve a capturar")
})

test("el aura solo se dibuja con portada, ajuste, música y barra; desmontada no repinta", { skip: sinAgs }, () => {
  spotify.poner({ reproduciendo: true })
  visible.poner(true)
  const a = aura.crearAuraCaratulaSpotify({ visible }, portada, caratula)
  const w = a.widget
  w.get_visible = () => w.props.visible
  const visto = () => w.props.visible
  assert.equal(visto(), true)
  a.animar(1)
  assert.ok(veces(w, "queue_draw") > 0)
  for (const [ajuste, apagado, encendido] of [[auraActiva, false, true], [portada, false, true], [visible, false, true],
    [spotify, null, { reproduciendo: true }]] as const) {
    ajuste.poner(apagado as never)
    assert.equal(visto(), false)
    ajuste.poner(encendido as never)
    assert.equal(visto(), true)
  }
  desmontar()
  const antes = veces(w, "queue_draw")
  a.animar(1)
  assert.equal(veces(w, "queue_draw"), antes)
})

test("la carátula local se reduce al hueco; sin fichero o por red no se pinta", { skip: sinAgs }, () => {
  const fuente = estado("file:///falso/portada.png")
  // Se intercepta la imagen que crea el componente por lo que le pone.
  const antes = creados.length
  portadaCompacta.default({ ruta: fuente })
  const imagen = creados.slice(antes).find((w: any) => w.tipo === "Gtk.Picture")
  const puesto = () => imagen.llamadas.filter(([n]: [string]) => n === "set_paintable").at(-1)![1][0]
  assert.equal(puesto().r, "/falso/portada.png")
  assert.ok(puesto().w <= 44 && puesto().h <= 44, "no se retiene la imagen a tamaño completo")
  for (const origen of ["https://ejemplo.invalid/a.png", "", "/falso/rota.png"]) {
    fuente.poner(origen)
    assert.equal(puesto(), null, origen)
    fuente.poner("/falso/portada.png")
  }
  emitir(imagen, "realize")
  desmontar()
  const veces_ = imagen.llamadas.length
  fuente.poner("/falso/otra.png")
  assert.equal(imagen.llamadas.length, veces_)
})
