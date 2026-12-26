// El menú del logo Arch: el botón que lo abre, cada fila y cada control de los desplegables de
// Wake up y Suspensión falsa, hasta el servicio al que llegan.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, emitir, pulsar, textos, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"

const s = <T>(v: T) => createState(v)
const [menuVisible, setFunctionsMenuVisible] = s(false)
const [despierto, ponerDespierto] = s(false)
const [restante] = s<number | null>(90)
const [minutos, ponerMinutos] = s("")
const [pantalla, ponerPantalla] = s(false)
const [bloqueoApagado] = s(true)
const [alVencer] = s(false)
const [sustituye, ponerSustituye] = s(false)
const [sfBloquear] = s(true)
const [sfMinutos, ponerSfMinutos] = s(0)
const [sfRestante, ponerSfRestante] = s<number | null>(null)
const [suprimido, ponerSuprimido] = s(false)
const [sfActiva, ponerSfActiva] = s(false)
let segundosPedidos = 0

let m: any, registro: any, indicador: any
if (!sinAgs) {
  const ruta = "ags/modulos/barra/funciones"
  const InlineEditableValue = await cargarTsx("ags/componentes/InlineEditableValue.tsx", {
    dobles: {
      "ags/gtk4": { Gdk: { KEY_Escape: 65307, BUTTON_SECONDARY: 3 } },
      "gi://GLib": { default: { idle_add: (_p: number, fn: () => void) => fn(), PRIORITY_DEFAULT_IDLE: 200, SOURCE_REMOVE: false } },
    },
  })
  const dobles = {
    "ags/estado/shell": {
      functionsMenuVisible: menuVisible, setFunctionsMenuVisible, closeAllPanels: espia("closeAllPanels"),
      panelAutoClose: (cerrar: () => void) => ({ onEnter: espia("entra"), onLeave: cerrar }),
    },
    "ags/servicios/energia/mantenerDespierto": {
      mantenerDespiertoActivo: despierto, tiempoRestanteMantenerDespierto: restante,
      pedirSegundosMantenerDespierto: () => { segundosPedidos++; return () => { segundosPedidos-- } },
      fijarMantenerDespiertoActivo: espia("despierto"), fijarMinutosMantenerDespierto: espia("minutos"),
      fijarMantenerPantallaActiva: espia("pantalla"), fijarBloquearApagado: espia("bloquearApagado"),
      fijarSuspensionFalsaAlVencer: espia("sfAlVencer"), minutosMantenerDespierto: minutos,
      mantenerPantallaActiva: pantalla, bloquearApagado: bloqueoApagado, suspensionFalsaAlVencer: alVencer,
    },
    "ags/servicios/energia/powerState": {
      sfSustituirReal: sustituye, sfBloquear, sfMinutosSuspensionReal: sfMinutos,
      setSfBloquear: espia("sfBloquear"), setSfMinutosSuspensionReal: espia("sfMinutos"),
    },
    "ags/servicios/energia/suspensionFalsa": {
      alternarSuspensionFalsa: espia("alternarSF"), plazoSuprimidoPorWakeUp: suprimido,
      segundosParaSuspensionReal: sfRestante, suspensionFalsaActiva: sfActiva,
    },
    "ags/modulos/barra/componentes/anclaBarra": { margenBajoBarra: () => 41 },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
    "ags/componentes/InlineEditableValue": InlineEditableValue,
  }
  const cargar = (n: string, extra = {}) => cargarTsx(`${ruta}/${n}.tsx`, { dobles: { ...dobles, ...extra } })
  const FilaMinutos = await cargar("FilaMinutos")
  const SubInterruptor = await cargar("SubInterruptor")
  const hijos = { [`${ruta}/FilaMinutos`]: FilaMinutos, [`${ruta}/SubInterruptor`]: SubInterruptor }
  const opcionesW = await cargar("OpcionesMantenerDespierto", hijos)
  const opcionesS = await cargar("OpcionesSuspensionFalsa", hijos)
  const conOpciones = { [`${ruta}/OpcionesMantenerDespierto`]: opcionesW, [`${ruta}/OpcionesSuspensionFalsa`]: opcionesS }
  const chip = await cargar("ChipEstadoFuncion", conOpciones)
  registro = await import("../../../../../ags/modulos/barra/funciones/registro.ts")
  const FilaFuncion = await cargar("FilaFuncion", { [`${ruta}/ChipEstadoFuncion`]: chip })
  m = await cargar("Funciones", { ...conOpciones, [`${ruta}/FilaFuncion`]: FilaFuncion, [`${ruta}/registro`]: registro })
  indicador = await cargar("IndicadorMantenerDespierto")
}

test("el botón del logo cierra lo demás al abrir y solo cierra el suyo al volver a pulsar", { skip: sinAgs }, () => {
  const b = m.default()
  anotado()
  pulsar(b)
  assert.equal(menuVisible(), true)
  assert.deepEqual(anotado(), [["closeAllPanels"]])
  pulsar(b)
  assert.equal(menuVisible(), false)
  assert.deepEqual(anotado(), [])
})

test("Escape cierra el menú y otra tecla se deja pasar", { skip: sinAgs }, () => {
  const v = m.MenuFunciones({})
  setFunctionsMenuVisible(true)
  const teclas = deTipo(v, "Gtk.EventControllerKey")[0]
  assert.equal(teclas.props.onKeyPressed(null, 1234), false)
  assert.equal(menuVisible(), true)
  assert.equal(teclas.props.onKeyPressed(null, 65307), true)
  assert.equal(menuVisible(), false)
  desmontar()
})

test("cada fila enseña su estado y manda en su servicio", { skip: sinAgs }, () => {
  anotado()
  const v = m.MenuFunciones({})
  assert.deepEqual(textos(v, false).filter((t) => ["CPU / RAM", "Wake up", "Suspensión falsa"].includes(t)),
    ["CPU / RAM", "Wake up", "Suspensión falsa"])
  pulsar(boton(v, "CPU / RAM"))
  assert.equal(registro.FUNCIONES_BARRA[0].habilitada.get(), true)
  assert.ok(boton(v, "CPU / RAM").clases.has("active"), "la fila se repinta encendida")
  pulsar(boton(v, "Wake up"))
  pulsar(boton(v, "Suspensión falsa"))
  assert.deepEqual(anotado(), [["despierto", true], ["alternarSF"]])
  desmontar()
})

test("desplegar Wake up: duración, pantalla, bloquear apagado y suspensión falsa al vencer", { skip: sinAgs }, () => {
  ponerDespierto(true)
  anotado()
  const v = m.MenuFunciones({})
  pulsar(boton(v, "Pantalla"))
  pulsar(boton(v, "Bloquear apagado"))
  pulsar(boton(v, "Susp. falsa al vencer"))
  assert.deepEqual(anotado(), [["pantalla", true], ["bloquearApagado", false], ["sfAlVencer", true]])
  ponerPantalla(true)
  pulsar(boton(v, "Pantalla"))
  assert.deepEqual(anotado(), [["pantalla", false]])

  const entrada = deTipo(v, "Gtk.Entry")[0]
  const valorBoton = deTipo(v, "button").find((b) => b.clases.has("qs-inline-value-btn"))!
  const confirmar = (texto: string) => {
    pulsar(valorBoton)
    entrada.text = texto
    entrada.props.onActivate()
  }
  confirmar("45")
  confirmar("")
  confirmar("999999")
  const [a, b, c] = anotado()
  assert.deepEqual([a, b], [["minutos", "45"], ["minutos", ""]], "0 o vacío es «sin límite»")
  assert.equal(c[0], "minutos")
  assert.ok(Number(c[1]) > 45 && Number(c[1]) < 999999, "el máximo acota")
  desmontar()
  ponerDespierto(false)
})

test("con la sustitución de la suspensión real puesta, «al vencer» queda insensible", { skip: sinAgs }, () => {
  ponerDespierto(true)
  ponerSustituye(true)
  const v = m.MenuFunciones({})
  const b = boton(v, "Susp. falsa al vencer")
  assert.equal(b.props.sensitive(), false)
  ponerSustituye(false)
  assert.equal(b.props.sensitive(), true)
  desmontar()
  ponerDespierto(false)
})

test("el desplegable de Suspensión falsa dice qué pasará con el plazo y cambia sus ajustes", { skip: sinAgs }, () => {
  ponerSfActiva(true)
  const v = m.MenuFunciones({})
  const nota = () => textos(arbol(v).filter((n) => n.clases?.has("fn-menu-nota")), false)[0]
  assert.equal(nota(), "No se suspenderá de verdad")
  ponerSfMinutos(30)
  assert.equal(nota(), "Suspensión real tras 30 min")
  ponerSfRestante(90)
  assert.match(nota()!, /^Suspensión real en /)
  ponerSuprimido(true)
  assert.equal(nota(), "En pausa: hay un Wake up activo")

  anotado()
  pulsar(boton(v, "Bloquear"))
  const entrada = deTipo(v, "Gtk.Entry")[0]
  pulsar(deTipo(v, "button").find((b) => b.clases.has("qs-inline-value-btn"))!)
  entrada.text = "15"
  entrada.props.onActivate()
  assert.deepEqual(anotado(), [["sfBloquear", false], ["sfMinutos", 15]])
  desmontar()
  ponerSfActiva(false)
  ponerSuprimido(false)
})

test("el chip de Wake up pide segundos solo mientras la fila está a la vista", { skip: sinAgs }, () => {
  const v = m.MenuFunciones({})
  const filas = arbol(v).filter((n) => n.senales?.has("map"))
  assert.equal(filas.length, 1)
  emitir(filas[0], "map")
  emitir(filas[0], "map")
  assert.equal(segundosPedidos, 1, "dos `map` seguidos no acumulan demanda")
  emitir(filas[0], "unmap")
  assert.equal(segundosPedidos, 0)
  desmontar()
})

test("el indicador de la barra solo se ve con Wake up y su título pide segundos al abrirse", { skip: sinAgs }, () => {
  const w = indicador.default()
  assert.equal(w.props.visible(), false)
  ponerDespierto(true)
  assert.equal(w.props.visible(), true)
  const soltar = w.titulo.subscribe(() => {})
  assert.equal(segundosPedidos, 1)
  soltar()
  assert.equal(segundosPedidos, 0)
  ponerDespierto(false)
})
