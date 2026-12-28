// Ajustes > Comportamiento: cada interruptor escribe SU ajuste, las filas del aviso de batería solo
// salen cuando pintan algo, y los límites (deslizador y casilla) y la atenuación llegan al ajuste.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar, deTipo } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, encendido, estado, interruptor, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }

const b = t.barra
const INTERRUPTORES: [string, string][] = [
  [b.ocultacionAutomatica.titulo, "barAutoHideEnabled"],
  [b.avisoBateria.titulo, "barraAvisoBateria"],
  [b.avisoBateria.vinculo.titulo, "barraAvisoBateriaUsaUmbralAhorro"],
  [t.ventanas.segundaAlLado.titulo, "segundaVentanaAlLado"],
  [t.inicioAudio.volumen.titulo, "startupVolumeMuted"],
  [t.inicioAudio.microfono.titulo, "startupMicMuted"],
  [t.inicioConectividad.bluetooth.titulo, "startupBluetoothOff"],
  [t.osd.volumen.titulo, "volumeOsdEnabled"],
  [t.osd.microfono.titulo, "micOsdEnabled"],
  [t.osd.brillo.titulo, "brightnessOsdEnabled"],
  [t.ventanas.anclaje.titulo, "anclarVentanasRofi"],
  [t.ventanas.traerUnica.titulo, "traerVentanaUnica"],
  [t.ventanas.seguirAlMover.titulo, "seguirVentanaAlMover"],
  [t.ventanas.escanerInicio.titulo, "escanerAppsInicio"],
  [t.ventanas.superSordo.titulo, "absorberSuperSinAtajo"],
]

const prefs = ajustes({
  ...Object.fromEntries(INTERRUPTORES.map(([, n]) => [n, false])),
  barraAvisoBateriaPct: 20, workspaceAppLimit: 3, workspaceVisibleLimit: 5, limiteArenasMemoria: 2,
  opacidadVentanasInactivas: "predeterminado",
})
const bateria = estado(true)

let m: any
if (!sinAgs) {
  const RUTA = "ags/modulos/ajustes"
  const comunes = await cargarComunes({
    "ags/modulos/ajustes/preferences": {
      ...prefs, BARRA_AVISO_BATERIA_MIN: 5, BARRA_AVISO_BATERIA_MAX: 100, WORKSPACE_APP_LIMIT_MIN: 1,
      WORKSPACE_APP_LIMIT_MAX: 6, WORKSPACE_VISIBLE_LIMIT_MIN: 1, WORKSPACE_VISIBLE_LIMIT_MAX: 9,
      LIMITE_ARENAS_MIN: 1, LIMITE_ARENAS_SIN_LIMITE: 9,
    },
    "ags/servicios/energia/powerState": { bateriaPresente: bateria },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: (d: any, fn: unknown) => { d.cambiar = fn } },
  })
  comunes[`${RUTA}/personalizacion/AjusteOpacidadInactivas`] =
    await cargarTsx(`${RUTA}/personalizacion/AjusteOpacidadInactivas.tsx`, { dobles: comunes })
  m = await cargarTsx(`${RUTA}/personalizacion/SeccionComportamiento.tsx`, { dobles: comunes })
}

const mostrarTodo = () => {
  bateria.poner(true)
  prefs.barAutoHideEnabled.poner(true)
  prefs.barraAvisoBateria.poner(true)
  prefs.barraAvisoBateriaUsaUmbralAhorro.poner(false)
}

test("cada interruptor enciende y apaga su propio ajuste y refleja el valor", { skip: sinAgs }, () => {
  mostrarTodo()
  const v = m.default()
  for (const [titulo, nombre] of INTERRUPTORES) {
    const poner = `set${nombre[0].toUpperCase()}${nombre.slice(1)}`
    mostrarTodo()
    const antes = prefs[nombre]()
    anotado()
    alternar(v, titulo)
    assert.deepEqual(anotado(), [[poner, !antes]], titulo)
    assert.equal(encendido(interruptor(v, titulo)), !antes, titulo)
    alternar(v, titulo)
    assert.deepEqual(anotado(), [[poner, antes]], titulo)
  }
  desmontar()
})

test("el aviso de batería solo se ofrece con batería, y su umbral solo si no va vinculado al ahorro", { skip: sinAgs }, () => {
  mostrarTodo()
  const v = m.default()
  const se = () => {
    const visibles = textos(v)
    return [b.avisoBateria.titulo, b.avisoBateria.vinculo.titulo, b.avisoBateria.umbral.titulo].map((x) => visibles.includes(x))
  }
  assert.deepEqual(se(), [true, true, true])
  prefs.barraAvisoBateriaUsaUmbralAhorro.poner(true)
  assert.deepEqual(se(), [true, true, false])
  prefs.barraAvisoBateria.poner(false)
  assert.deepEqual(se(), [true, false, false])
  prefs.barAutoHideEnabled.poner(false)
  assert.equal(valor(interruptor(v, b.avisoBateria.titulo).props.sensitive), false, "sin ocultación no hay aviso")
  prefs.barraAvisoBateria.poner(true)
  assert.deepEqual(se(), [true, false, false])
  bateria.poner(false)
  assert.deepEqual(se(), [false, false, false])
  desmontar()
})

test("límites de escritorios y umbral: casilla y deslizador guardan y siguen al valor", { skip: sinAgs }, () => {
  mostrarTodo()
  const v = m.default()
  anotado()
  const casillas = deTipo(v, "InlineEditableValue")
  const deslizadores = deTipo(v, "Gtk.Scale")
  // En orden de pantalla: umbral de batería, apps por escritorio, escritorios visibles y reservas de memoria.
  const esperado = [
    ["setBarraAvisoBateriaPct", "barraAvisoBateriaPct", 5, 100],
    ["setWorkspaceAppLimit", "workspaceAppLimit", 1, 6],
    ["setWorkspaceVisibleLimit", "workspaceVisibleLimit", 1, 9],
    ["setLimiteArenasMemoria", "limiteArenasMemoria", 1, 9],
  ] as const
  assert.equal(casillas.length, 4)
  assert.equal(deslizadores.length, 4)
  esperado.forEach(([poner, nombre, min, max], i) => {
    assert.deepEqual([casillas[i].props.min, casillas[i].props.max], [min, max], nombre)
    assert.deepEqual([deslizadores[i].props.adjustment.lower, deslizadores[i].props.adjustment.upper], [min, max], nombre)
    assert.equal(casillas[i].props.getValue(), prefs[nombre](), nombre)
    casillas[i].props.onCommit(4)
    deslizadores[i].cambiar(2)
    assert.deepEqual(anotado(), [[poner, 4], [poner, 2]], nombre)
    assert.equal(deslizadores[i].props.adjustment.value, 2, `${nombre}: el deslizador sigue al ajuste`)
  })
  desmontar()
  prefs.workspaceAppLimit.poner(6)
  assert.equal(deslizadores[1].props.adjustment.value, 2, "desmontado ya no sigue")
})

test("el máximo de reservas de memoria se lee como «sin límite»", { skip: sinAgs }, () => {
  const casilla = deTipo(m.default(), "InlineEditableValue")[3]
  prefs.limiteArenasMemoria.poner(8)
  assert.equal(valor(casilla.props.display), "8")
  prefs.limiteArenasMemoria.poner(9)
  assert.equal(valor(casilla.props.display), t.memoria.limiteReservas.sinLimite)
  desmontar()
})

test("atenuación de ventanas inactivas: el desplegable guarda el modo y marca el actual", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const selector = junto(v, t.ventanas.opacidadInactivas.titulo, (n) => n.tipo === "DisplaySelect")
  assert.deepEqual(valor(selector.props.options).filter((o: any) => o.active).map((o: any) => o.value), ["predeterminado"])
  selector.props.onSelect("desactivado")
  assert.deepEqual(anotado(), [["setOpacidadVentanasInactivas", "desactivado"]])
  assert.equal(valor(selector.props.current), t.ventanas.opacidadInactivas.opciones.desactivado)
  desmontar()
})
