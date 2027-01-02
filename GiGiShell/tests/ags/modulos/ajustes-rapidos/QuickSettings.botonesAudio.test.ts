// Los botones del submenú de volumen: silenciar, punto dulce (marcar con confirmación e ir a él),
// cambiar entre aparatos y aplicaciones, y la lista de ocultos.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, pulsar, textos, tiene, valor } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { turno } from "../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia } from "../_dobles.ts"
import { ponerReloj } from "../../_reloj.ts"

const aparato = (id: number, nodo: string, isDefault = false) => ({
  id, isDefault, volume: 0.4, mute: false, description: `Aparato ${id}`, name: "", route: null, routes: [],
  get_pw_property: (k: string) => (k === "node.name" ? nodo : null), connect: () => 1, disconnect() {},
})
const altavoces = [aparato(1, "alsa_output.usb-uno", true), aparato(2, "alsa_output.usb-dos")]
const stream = { id: 9, volume: 0.4, mute: false, connect: () => 1, disconnect() {} }
const audio = {
  speakers: altavoces, streams: [stream], defaultSpeaker: altavoces[0],
  get_speakers: () => altavoces, connect: () => 1, disconnect() {},
}
const [marcas, ponerMarcas] = createState({} as Record<string, number>)
let respuesta = true

let menu: any
if (!sinAgs) {
  ponerReloj()
  const gtk4 = { Gdk: { BUTTON_PRIMARY: 1, BUTTON_SECONDARY: 3 } }
  const cabecera = await cargarTsx("ags/modulos/ajustes-rapidos/componentes/QsMenuHeader.tsx", {
    dobles: { "ags/gtk4": gtk4 },
  })
  // Las filas cargan WirePlumber por sus servicios y los dobles quedan fijados en la primera carga.
  const doblesFilas = {
    "ags/gtk4": gtk4,
    "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
    "ags/estado/shell": await cargarTsx("ags/estado/shell.tsx"),
    "ags/servicios/multimedia/presentacionApps": {
      presentacionApp: () => ({ nombre: "Reproductor", icono: "audio", gicono: null, glifo: null }),
    },
    "ags/servicios/multimedia/escrituraVolumen": {
      fijarVolumenEndpoint: (e: { id: number }, v: number) => espia("volumen")(e.id, v),
    },
    "ags/servicios/multimedia/puntosDulces": {
      puntosDulces: marcas,
      fijarPuntoDulce: (k: string, v: number) => { espia("marcar")(k, v); ponerMarcas({ ...marcas(), [k]: v }) },
    },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
    "ags/modulos/confirmacion/Confirmacion": {
      pedirConfirmacion: (p: { titulo: string }) => { espia("preguntar")(p.titulo); return Promise.resolve(respuesta) },
    },
  }
  const filasDispositivo = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioDeviceRow.tsx", { dobles: doblesFilas })
  const filaMezcla = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioStreamRow.tsx", { dobles: doblesFilas })
  const m = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioMenu.tsx", {
    dobles: {
      "ags/modulos/ajustes-rapidos/componentes/QsMenuHeader": cabecera,
      "ags/gtk4": gtk4,
      "ags/estado/shell": await cargarTsx("ags/estado/shell.tsx"),
      "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
      "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
      "ags/servicios/multimedia/presentacionApps": {
        presentacionApp: () => ({ nombre: "Reproductor", icono: "audio", gicono: null, glifo: null }),
      },
      "ags/servicios/multimedia/escrituraVolumen": {
        fijarVolumenEndpoint: (e: { id: number }, v: number) => espia("volumen")(e.id, v),
      },
      "ags/servicios/multimedia/puntosDulces": {
        puntosDulces: marcas,
        fijarPuntoDulce: (k: string, v: number) => { espia("marcar")(k, v); ponerMarcas({ ...marcas(), [k]: v }) },
      },
      "ags/modulos/confirmacion/Confirmacion": {
        pedirConfirmacion: (p: { titulo: string }) => { espia("preguntar")(p.titulo); return Promise.resolve(respuesta) },
      },
      "ags/modulos/ajustes-rapidos/QsAudioDeviceRow": filasDispositivo,
      "ags/modulos/ajustes-rapidos/QsAudioStreamRow": filaMezcla,
    },
  })
  menu = m.default({ kind: "speaker", onBack: espia("volver") })
}

const filas = () => porClase(menu, "qs-audio-item")
const gesto = { set_state: () => {} }

test("silenciar aparato, volver y cambiar a la mezcla de aplicaciones", { skip: sinAgs }, () => {
  anotado()
  const silenciar = () => porClase(filas()[1], "qs-audio-card-btn")[0]
  pulsar(silenciar())
  assert.equal(altavoces[1].mute, true)
  pulsar(silenciar())
  assert.equal(altavoces[1].mute, false)
  const [volver, modo] = porClase(menu, "qs-icon-btn")
  pulsar(volver)
  assert.equal(anotado()[0][0], "volver")
  const dispositivos = () => textos(menu).includes("DISPOSITIVOS DE SALIDA")
  const antes = textos(modo, false)[0]
  pulsar(modo)
  assert.notEqual(textos(modo, false)[0], antes)
  assert.equal(dispositivos(), false)
  const app = porClase(menu, "qs-audio-app-item")[0]
  pulsar(porClase(app, "qs-audio-card-btn")[0])
  assert.equal(stream.mute, true)
  arbol(app).find((n) => n.tipo.endsWith("GestureClick") && n.props.button === 3).props.onPressed()
  assert.equal(stream.mute, false)
  pulsar(modo)
  assert.equal(dispositivos(), true)
})

test("punto dulce: se marca tras confirmar y el botón lleva el volumen a la marca", { skip: sinAgs }, async () => {
  anotado()
  const marcador = () => arbol(filas()[1]).find((n) => n.tipo.endsWith("GestureClick") && n.props.button === 3 && n.props.propagationPhase !== undefined)
  const ir = () => porClase(filas()[1], "qs-audio-dulce-btn")[0]
  assert.equal(valor(ir().props.visible), false)
  respuesta = false
  marcador().props.onPressed(gesto)
  await turno()
  assert.deepEqual(anotado().map((a) => a[0]), ["preguntar"], "cancelado no marca")
  respuesta = true
  marcador().props.onPressed(gesto)
  await turno()
  const hechas = anotado()
  assert.deepEqual(hechas.map((a) => a[0]), ["preguntar", "marcar"])
  assert.equal(hechas[1][2], 0.4)
  assert.equal(valor(ir().props.visible), true)
  altavoces[1].volume = 0.9
  pulsar(ir())
  assert.deepEqual(anotado(), [["volumen", 2, 0.4]])
})

test("ocultos: la cabecera despliega y el ojo restaura", { skip: sinAgs }, () => {
  arbol(filas()[1]).find((n) => n.tipo.endsWith("GestureClick") && n.props.button === 3 && n.props.propagationPhase === undefined).props.onPressed()
  assert.equal(filas().length, 1)
  const cabecera = porClase(menu, "qs-audio-ocultos-cab")[0]
  const contenido = () => cabecera.padre.hijos[1]
  assert.equal(valor(contenido().props.visible), false)
  pulsar(cabecera)
  assert.equal(valor(contenido().props.visible), true)
  pulsar(porClase(porClase(menu, "qs-audio-oculto")[0], "qs-audio-card-btn")[0])
  assert.equal(filas().length, 2)
  desmontar()
})
