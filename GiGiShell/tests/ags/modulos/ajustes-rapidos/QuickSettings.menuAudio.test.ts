// El submenú de volumen: elegir aparato (preferencia persistente con wpctl y mover lo que ya suena),
// ocultarlo y guardar el volumen por aparato y por app.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, textos } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { ejecutados, sistema, turno } from "../../servicios/energia/_falsos.ts"
import { ponerReloj } from "../../_reloj.ts"

const aparato = (id: number, nodo: string, isDefault = false) => ({
  id, isDefault, volume: 0.5, mute: false, description: `Aparato ${id}`, name: "", route: null, routes: [],
  get_pw_property: (k: string) => (k === "node.name" ? nodo : null), connect: () => 1, disconnect() {},
})
const altavoces = [aparato(1, "alsa_output.usb-uno", true), aparato(2, "alsa_output.usb-dos"), aparato(3, "")]
const stream = { id: 9, volume: 0.4, mute: false, connect: () => 1, disconnect() {} }
const audio = {
  speakers: altavoces, streams: [stream], defaultSpeaker: altavoces[0],
  get_speakers: () => altavoces, connect: () => 1, disconnect() {},
}
const [presets, ponerPresets] = createState({} as Record<string, number>)
const [marcas, ponerMarcas] = createState({} as Record<string, number>)
const escritos: [number, number][] = []
const guardados: object[] = []

let menu: any, crearMenu: any
let audioDisponible = true
if (!sinAgs) {
  ponerReloj()
  const doblesFilas = {
    "ags/gtk4": { Gdk: { BUTTON_PRIMARY: 1, BUTTON_SECONDARY: 3 } },
    "ags/estado/shell": await cargarTsx("ags/estado/shell.tsx"),
    "gi://AstalWp": { default: { get_default: () => audioDisponible ? { audio } : null } },
    "ags/servicios/multimedia/escrituraVolumen": {
      fijarVolumenEndpoint: (e: { id: number }, v: number) => { escritos.push([e.id, v]) },
    },
    "ags/servicios/multimedia/presetsApps": {
      audioPresets: presets, setAudioPresets: ponerPresets,
      guardarAudioPresets: (p: object) => { guardados.push(p) },
      clavePreset: (_t: string, n: string) => `app:${n}`, nombreDeProps: () => "Reproductor", propsDeStream: () => ({}),
    },
    "ags/servicios/multimedia/puntosDulces": {
      puntosDulces: marcas, fijarPuntoDulce: (k: string, v: number) => { ponerMarcas({ ...marcas(), [k]: v }) },
    },
    "ags/servicios/multimedia/presentacionApps": {
      presentacionApp: () => ({ nombre: "Reproductor", icono: "audio", gicono: null, glifo: null }),
    },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
  }
  const filasDispositivo = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioDeviceRow.tsx", { dobles: doblesFilas })
  const filaMezcla = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioStreamRow.tsx", { dobles: doblesFilas })
  const m = await cargarTsx("ags/modulos/ajustes-rapidos/QsAudioMenu.tsx", {
    dobles: {
      "ags/gtk4": { Gdk: { BUTTON_PRIMARY: 1, BUTTON_SECONDARY: 3 } },
      "ags/estado/shell": await cargarTsx("ags/estado/shell.tsx"),
      "gi://AstalWp": { default: { get_default: () => audioDisponible ? { audio } : null } },
      "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
      "ags/servicios/multimedia/presentacionApps": {
        presentacionApp: () => ({ nombre: "Reproductor", icono: "audio", gicono: null, glifo: null }),
      },
      "ags/servicios/multimedia/escrituraVolumen": {
        fijarVolumenEndpoint: (e: { id: number }, v: number) => { escritos.push([e.id, v]) },
      },
      "ags/servicios/multimedia/presetsApps": {
        audioPresets: presets, setAudioPresets: ponerPresets,
        guardarAudioPresets: (p: object) => { guardados.push(p) },
        clavePreset: (_t: string, n: string) => `app:${n}`, nombreDeProps: () => "Reproductor", propsDeStream: () => ({}),
      },
      "ags/modulos/ajustes-rapidos/QsAudioDeviceRow": filasDispositivo,
      "ags/modulos/ajustes-rapidos/QsAudioStreamRow": filaMezcla,
    },
  })
  crearMenu = m.default
  menu = crearMenu({ kind: "speaker", onBack: () => {} })
}

const filas = () => porClase(menu, "qs-audio-item")
const gestos = (fila: any, boton: number) =>
  arbol(fila).filter((n) => n.tipo.endsWith("GestureClick") && n.props.button === boton)
const elegir = async (i: number) => {
  ejecutados.length = 0
  await gestos(filas()[i], 1)[0].props.onPressed()
  await turno()
}

// Todas las órdenes llevan delante su límite de tiempo.
const ordenes = () => ejecutados.map((a) => { assert.equal(a[0], "timeout"); return a.slice(2) })

test("elegir un aparato fija la preferencia y mueve lo que ya suena", { skip: sinAgs }, async () => {
  sistema.responder = (a) => a[3] === "list" ? "41\tx\n57\ty\n" : ""
  try {
    await elegir(1)
    assert.deepEqual(ordenes(), [
      ["wpctl", "set-default", "2"],
      ["pactl", "list", "short", "sink-inputs"],
      ["pactl", "--", "move-sink-input", "41", "alsa_output.usb-dos"],
      ["pactl", "--", "move-sink-input", "57", "alsa_output.usb-dos"],
    ])
    assert.ok(filas()[1].props.cssClasses().includes("active"))
  } finally {
    sistema.responder = () => ""
  }
})

test("sin node.name se le pregunta a wpctl; si no lo sabe, no se mueve nada", { skip: sinAgs }, async () => {
  sistema.responder = (a) => {
    if (a[3] === "inspect") return '  * node.name = "alsa_output.tres"\n'
    return a[3] === "list" ? "41\tx\n" : ""
  }
  try {
    await elegir(2)
    assert.deepEqual(ordenes(), [
      ["wpctl", "set-default", "3"],
      ["wpctl", "inspect", "3"],
      ["pactl", "list", "short", "sink-inputs"],
      ["pactl", "--", "move-sink-input", "41", "alsa_output.tres"],
    ])
  } finally {
    sistema.responder = () => ""
  }
  await elegir(2)
  assert.equal(ejecutados.length, 2)
})

test("el submenú puede montarse sin servicio de audio", { skip: sinAgs }, () => {
  audioDisponible = false
  try {
    assert.equal(crearMenu({ kind: "speaker", onBack() {} }).tipo, "box")
  } finally {
    audioDisponible = true
  }
})

test("clic derecho oculta un aparato, pero nunca el que está en uso", { skip: sinAgs }, async () => {
  await elegir(0)
  const ocultos = () => textos(menu, false).filter((t) => t.startsWith("OCULTOS"))
  gestos(filas()[0], 3)[0].props.onPressed()
  assert.deepEqual([filas().length, ocultos()], [3, ["OCULTOS (0)"]])
  gestos(filas()[1], 3)[0].props.onPressed()
  assert.deepEqual([filas().length, ocultos()], [2, ["OCULTOS (1)"]])
  const restaurar = porClase(menu, "qs-audio-oculto")[0]
  gestos(restaurar, 3)[0].props.onPressed()
  assert.deepEqual([filas().length, ocultos()], [3, ["OCULTOS (0)"]])
})

test("el volumen tecleado se aplica y se guarda, por aparato y por app", { skip: sinAgs }, () => {
  const campos = arbol(menu).filter((n) => n.tipo === "InlineEditableValue")
  assert.equal(campos.length, 4)
  campos[1].props.onCommit(80)
  assert.deepEqual(escritos.at(-1), [2, 0.8])
  assert.equal(Object.values(presets()).at(-1), 0.8)
  campos[3].props.onCommit(25)
  assert.deepEqual(escritos.at(-1), [9, 0.25])
  assert.equal(presets()["app:Reproductor"], 0.25)
  assert.deepEqual(guardados.at(-1), presets())
  assert.equal(guardados.length, 2)
})
