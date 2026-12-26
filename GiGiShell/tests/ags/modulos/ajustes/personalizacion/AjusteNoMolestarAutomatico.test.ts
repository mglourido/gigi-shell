// «No molestar» automático y popups de conversación, sobre la lista de clases de ventana compartida:
// elegir el modo de cada situación, añadir a mano o la ventana actual, y quitar.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { cargarComunes, entrada, estado, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }
import { CONDICIONES_SILENCIO, MODOS_SILENCIO } from "../../../../../ags/modulos/notificaciones/autoDnd/politica.ts"

const politica = estado(Object.fromEntries(CONDICIONES_SILENCIO.map((c) => [c, { modo: "todo", apps: [] as string[] }])) as any)
const completa = estado([] as string[])
const popups = estado(["charla"] as string[])
const hypr = { focusedClient: { class: " Editor " } as any, clientes: [] as any[], get_clients: () => hypr.clientes }

let m: any, dePopups: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "gi://AstalHyprland": { default: { get_default: () => hypr } },
    "ags/modulos/ajustes/preferences": {
      silencioAuto: politica, autoDndFullscreenApps: completa, popupsConversacion: popups,
      setModoSilencio: espia("modo"), addAppSilencio: espia("anadirEn"), removeAppSilencio: espia("quitarDe"),
      addAutoDndApp: espia("anadirCompleta"), removeAutoDndApp: espia("quitarCompleta"),
      addPopupConversacion: espia("anadirPopup"), removePopupConversacion: espia("quitarPopup"),
    },
  })
  const cargar = (n: string) => cargarTsx(`ags/modulos/ajustes/personalizacion/${n}.tsx`, { dobles: comunes })
  m = await cargar("AjusteNoMolestarAutomatico")
  dePopups = await cargar("AjustePopupsConversacion")
}

test("cada situación tiene sus tres modos, y la lista de permitidas solo con «apps»", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const de = (c: string) => junto(v, (t.noMolestar.condiciones as any)[c], (n) => tiene(n, "re-seg"))
  const bloques = porClase(v, "re-seg")
  assert.equal(bloques.length, CONDICIONES_SILENCIO.length * MODOS_SILENCIO.length)
  bloques.forEach(pulsar)
  assert.deepEqual(anotado(), CONDICIONES_SILENCIO.flatMap((c) => MODOS_SILENCIO.map((x) => ["modo", c, x])))
  assert.ok(de(CONDICIONES_SILENCIO[0]))
  const listas = () => textos(v).filter((x) => x === t.noMolestar.permitidas.titulo).length
  assert.equal(listas(), 0)
  politica.poner({ ...politica(), [CONDICIONES_SILENCIO[0]]: { modo: "apps", apps: ["una"] } })
  assert.equal(listas(), 1)
  assert.ok(textos(v).includes("una"))
  pulsar(porClase(v, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["quitarDe", CONDICIONES_SILENCIO[0], "una"]])
  desmontar()
})

test("añadir: lo escrito sin espacios y vacía la casilla; vacío no hace nada", { skip: sinAgs }, () => {
  const v = dePopups.default()
  anotado()
  const e = entrada(v, t.popupsConversacion.placeholder)
  e.set_text("   ")
  pulsar(boton(v, t.popupsConversacion.anadir))
  assert.deepEqual(anotado(), [])
  e.set_text("  mensajeria ")
  e.props.onActivate()
  assert.deepEqual(anotado(), [["anadirPopup", "mensajeria"]])
  assert.equal(e.texto, "")
  e.set_text("otra")
  pulsar(boton(v, t.popupsConversacion.anadir))
  assert.deepEqual(anotado(), [["anadirPopup", "otra"]])
  popups.poner(["charla", "otra"])
  pulsar(porClase(v, "sp-rule-del")[1])
  assert.deepEqual(anotado(), [["quitarPopup", "otra"]])
  desmontar()
})

test("«ventana actual»: la enfocada, o la que esté a pantalla completa en la lista de juegos", { skip: sinAgs }, () => {
  const ventana = new RegExp(t.popupsConversacion.ventana)
  const v = dePopups.default()
  anotado()
  pulsar(boton(v, ventana))
  assert.deepEqual(anotado(), [["anadirPopup", "Editor"]])
  hypr.focusedClient = null
  pulsar(boton(v, ventana))
  assert.deepEqual(anotado(), [])
  desmontar()

  const todo = m.default()
  hypr.focusedClient = { class: "Terminal" }
  hypr.clientes = [{ class: "Maximizada", fullscreen: 1 }, { class: "Juego", fullscreen: 2 }]
  anotado()
  const botones = porClase(todo, "sp-clases").filter((n) => textos(n, false).includes(t.noMolestar.lista.titulo))
  pulsar(boton(botones.at(-1), new RegExp(t.noMolestar.lista.ventana)))
  assert.deepEqual(anotado(), [["anadirCompleta", "Juego"]])
  hypr.clientes = []
  pulsar(boton(botones.at(-1), new RegExp(t.noMolestar.lista.ventana)))
  assert.deepEqual(anotado(), [["anadirCompleta", "Terminal"]])
  desmontar()
})
