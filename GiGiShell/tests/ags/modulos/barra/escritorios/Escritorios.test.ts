// La tira de escritorios de la barra: qué pastillas salen, y que cada gesto (clic, Ctrl+clic y número,
// arrastre, Ctrl+arrastre, clic derecho y central en un icono, clic derecho en el número) llegue a la
// operación que toca sobre Hyprland.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { arbol, createState, textos, tiene, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados, turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout", "Date"] })

const monitor = { id: 0, activeWorkspace: { id: 1 }, x: 0, y: 0 }
const otro = { id: 1, activeWorkspace: { id: 9 }, x: 1920, y: 0 }
const ws = (id: number, m = monitor) => ({ id, name: String(id), monitor: m })
const cliente = (address: string, id: number, extra = {}) => ({ address, workspace: { id }, title: address, ...extra })
let espacios = [ws(1), ws(2), ws(3), ws(9, otro)]
let clientes = [cliente("a1", 1), cliente("b2", 2), cliente("c3", 3), cliente("z9", 9)]
let refrescarDatos: () => void = () => {}
const cambiosIconos = new Set<() => void>()
let glifo = "G"
let operacion = false
// Lo que contesta el compositor al preguntarle por Ctrl.
let control = false
let suscripciones = 0
const [limite] = createState(10)
const [limiteApps] = createState(3)
const [titulos] = createState(true)
const [previa, ponerPrevia] = createState(true)
const [suspendida] = createState(false)
const [ancla] = createState(2)
const [visible] = createState(true)

let m: any
if (!sinAgs) {
  const dobles = {
    "gi://Gdk": { default: {
      BUTTON_PRIMARY: 1, BUTTON_MIDDLE: 2, BUTTON_SECONDARY: 3, ModifierType: { CONTROL_MASK: 4 },
      KEY_Escape: 65307, KEY_0: 48, KEY_1: 49, KEY_9: 57,
    } },
    "ags/modulos/ajustes/preferences": {
      workspaceVisibleLimit: limite, workspaceAppLimit: limiteApps, titulosAppsWorkspaceActivos: titulos,
      wsPreviewEnabled: previa,
    },
    "ags/servicios/energia/powerState": { wsPreviewSuspended: suspendida },
    "ags/servicios/escritorios/controlador": {
      obtenerHyprland: () => ({
        get_monitor_by_name: () => monitor, get_monitors: () => [monitor, otro],
        get_workspaces: () => espacios, get_clients: () => clientes,
        focusedClient: { address: "a1", monitor: { id: 0 } },
      }),
      hayOperacionEscritorios: () => operacion,
      suscribirDatosEscritorios: (fn: () => void) => { suscripciones++; refrescarDatos = fn; fn(); return () => { suscripciones-- } },
    },
    "ags/servicios/escritorios/operaciones": {
      enfocarEscritorio: espia("enfocar", () => Promise.resolve()), desplazarEscritorios: espia("desplazar"),
      intercambiarEscritorios: espia("intercambiar"), controlPulsado: () => Promise.resolve(control),
    },
    "ags/servicios/escritorios/ancla": { idEscritorioAncla: ancla },
    "ags/servicios/escritorios/especiales": { esEscritorioEspecial: (id: number) => id < 0 },
    "ags/servicios/ventanas/emergentesX11": { esVentanaEmergenteX11: (c: any) => !!c.emergente },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
    "ags/servicios/aplicaciones/iconosSistema": {
      observarCambiosIconos: (fn: () => void) => {
        cambiosIconos.add(fn)
        return () => { cambiosIconos.delete(fn) }
      },
    },
    "ags/servicios/escritorios/iconos": {
      TAMANO_IMAGEN: 16,
      obtenerIconosClientesEscritorio: (cs: any[]) => cs.map((c) => ({
        direccion: c.address, esGlifo: true, icono: glifo, tamano: 16, claseAplicacion: "x",
        flotante: false, descripcion: () => `titulo ${c.address}`,
      })),
    },
    "ags/modulos/barra/escritorios/gestorVistaPrevia": {
      crearGestorVistaPreviaEscritorios: () => ({
        alEntrar: espia("entra"), alSalir: espia("sale"), mostrar: espia("previa"), cerrar: espia("cerrarPrevia"),
        eliminar: espia("eliminarPrevia"),
      }),
    },
  }
  const Boton = await cargarTsx("ags/modulos/barra/escritorios/BotonEscritorio.tsx", { dobles })
  m = await cargarTsx("ags/modulos/barra/escritorios/Escritorios.tsx", {
    dobles: { ...dobles, "ags/modulos/barra/escritorios/BotonEscritorio": Boton },
  })
}

const interaccion = () => ({
  cambiarArrastre: espia("arrastre"), cambiarVistaPrevia: () => {}, adquirirTeclado: espia("teclado"),
  liberarTeclado: espia("sinTeclado"),
})
const montar = () => {
  const raiz = m.default({ get_connector: () => "DP-X", get_geometry: () => ({ x: 0, y: 0 }) },
    { visible }, interaccion())
  const botones = () => arbol(raiz).filter((n) => tiene(n, "ws-btn"))
  const numeros = () => botones().map((b) => textos(arbol(b).find((n) => tiene(n, "ws-id")), false)[0])
  // Los controladores que el botón cuelga a mano, una sola vez por botón.
  const gestos = (b: any) => {
    const puestos = b.llamadas.filter(([n]: [string]) => n === "add_controller").map(([, a]: any) => a[0])
    const de = (tipo: string) => puestos.find((c: any) => c.tipo === tipo)
    return { clic: de("Gtk.GestureClick"), arrastre: de("Gtk.GestureDrag"), teclas: de("Gtk.EventControllerKey"), foco: de("Gtk.EventControllerFocus") }
  }
  anotado()
  return { raiz, botones, numeros, gestos }
}
// La respuesta del compositor es asíncrona: se deja pasar antes de mirar qué se ha hecho.
const pulsarPastilla = async (clic: any, conControl = false) => {
  control = conControl
  clic.senales.get("pressed")[0]()
  control = false
  clic.senales.get("released")[0]()
  await turno()
}
const solo = () => anotado().map((a) => a.filter((x) => typeof x !== "object" || Array.isArray(x)))

test("salen los escritorios de ESTE monitor con ventanas o activo, sin contar emergentes de X11", { skip: sinAgs }, () => {
  clientes = [cliente("a1", 1), cliente("b2", 2, { emergente: true }), cliente("c3", 3), cliente("z9", 9)]
  const t = montar()
  assert.deepEqual(t.numeros(), ["1", "3"])
  assert.ok(t.botones()[0].props.cssClasses().includes("focused"))
  clientes = [cliente("b2", 2)]
  refrescarDatos()
  assert.deepEqual(t.numeros(), ["1", "2"], "el activo se queda aunque esté vacío")
  desmontar()
  assert.equal(suscripciones, 0)
  clientes = [cliente("a1", 1), cliente("b2", 2), cliente("c3", 3), cliente("z9", 9)]
})

test("un cambio de iconos refresca la barra sin una señal de Hyprland", { skip: sinAgs }, () => {
  const t = montar()
  const iconos = () => textos(t.botones()[0], false)
  assert.ok(iconos().includes("G"))
  glifo = "Nuevo glifo"
  try {
    // A mitad de un intercambio se vería el orden intermedio; al terminar avisa el controlador.
    operacion = true
    for (const cambiar of cambiosIconos) cambiar()
    assert.ok(iconos().includes("G"))
    operacion = false
    for (const cambiar of cambiosIconos) cambiar()
    assert.ok(iconos().includes("Nuevo glifo"))
  } finally {
    operacion = false
    glifo = "G"
    desmontar()
  }
  assert.equal(cambiosIconos.size, 0)
})

test("clic enfoca el escritorio; Ctrl+clic y un número lo renumera; Escape lo cancela", { skip: sinAgs }, async () => {
  const t = montar()
  const { clic, teclas } = t.gestos(t.botones()[1])
  await pulsarPastilla(clic)
  assert.deepEqual(solo(), [["enfocar", 2, "2"]])

  await pulsarPastilla(clic, true)
  assert.deepEqual(anotado().map((a) => a[0]), ["teclado"])
  const tecla = (codigo: number) => teclas.senales.get("key-pressed")[0](teclas, codigo)
  assert.equal(tecla(97), false)
  assert.equal(tecla(65307), true)
  assert.deepEqual(anotado().map((a) => a[0]), ["sinTeclado"])
  assert.equal(tecla(49 + 4), false, "cancelado: el número ya no hace nada")

  await pulsarPastilla(clic, true)
  anotado()
  assert.equal(tecla(49 + 6), true)
  assert.deepEqual(solo(), [["sinTeclado"], ["intercambiar", 2, 7, 1]])

  // El escritorio 9 es de otro monitor: no se le puede robar el número.
  await pulsarPastilla(clic, true)
  anotado()
  tecla(49 + 8)
  assert.deepEqual(anotado().map((a) => a[0]), ["sinTeclado"])

  await pulsarPastilla(clic, true)
  anotado()
  mock.timers.tick(3000)
  assert.deepEqual(anotado().map((a) => a[0]), ["sinTeclado"], "a los 3 s se abandona")
  desmontar()
})

test("arrastrar desplaza el escritorio y con Ctrl lo intercambia; un toque corto no arrastra", { skip: sinAgs }, async () => {
  const t = montar()
  const arrastrar = async (indice: number, dx: number, conControl: boolean, espera = 400) => {
    const boton = t.botones()[indice]
    boton.compute_point = () => [true, { x: 0 }]
    boton.get_allocated_width = () => 30
    const { clic, arrastre } = t.gestos(boton)
    control = false
    clic.senales.get("pressed")[0]()
    mock.timers.tick(espera)
    arrastre.senales.get("drag-begin")[0](arrastre, 5)
    arrastre.senales.get("drag-update")[0](arrastre, dx)
    control = conControl
    arrastre.senales.get("drag-end")[0](arrastre, dx)
    clic.senales.get("released")[0]()
    await turno()
  }
  await arrastrar(0, 64, false)
  assert.deepEqual(solo(), [["arrastre", true], ["desplazar", 1, 3, [1, 2, 3], 1], ["arrastre", false]])
  assert.deepEqual(t.numeros(), ["2", "3", "1"], "se ve movido sin esperar a Hyprland")
  refrescarDatos()
  await arrastrar(2, -32, true)
  assert.deepEqual(solo(), [["arrastre", true], ["intercambiar", 3, 2, 1], ["arrastre", false]])
  refrescarDatos()
  await arrastrar(0, 64, false, 100)
  assert.deepEqual(solo(), [["enfocar", 1, "1"]], "soltado antes de 300 ms es un clic")
  desmontar()
})

test("un botón que desaparece antes de saber si había Ctrl no se queda con el teclado", { skip: sinAgs }, async () => {
  const t = montar()
  const { clic } = t.gestos(t.botones()[1])
  anotado()
  const respuesta = pulsarPastilla(clic, true)
  desmontar()
  await respuesta
  assert.ok(!anotado().some((a) => a[0] === "teclado" || a[0] === "enfocar"))
})

test("en un icono, clic derecho pone pantalla completa y el central maximiza esa ventana", { skip: sinAgs }, async () => {
  const t = montar()
  const iconos = arbol(t.botones()[1]).filter((n) => tiene(n, "ws-glyph-btn"))
  assert.equal(iconos.length, 1)
  assert.equal(iconos[0].titulo(), "titulo b2")
  const [derecho, central] = deTipo(iconos[0], "Gtk.GestureClick")
  for (const [gesto, modo] of [[derecho, "fullscreen"], [central, "maximized"]] as const) {
    ejecutados.length = 0
    gesto.props.onPressed()
    for (let i = 0; i < 5; i++) await turno()
    assert.deepEqual(ejecutados, [
      ["hyprctl", "dispatch", `hl.dsp.window.fullscreen({mode='${modo}', action='toggle', window='address:0xb2'})`],
      ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xb2'})"],
    ])
  }
  desmontar()
})

test("clic derecho en el número abre la vista previa, salvo que esté apagada en Ajustes", { skip: sinAgs }, () => {
  const t = montar()
  const numero = arbol(t.botones()[1]).find((n) => tiene(n, "ws-num-btn"))!
  const derecho = deTipo(numero, "Gtk.GestureClick")[0]
  const gesto = { get_widget: () => widget("ancla") }
  derecho.props.onPressed(gesto)
  assert.deepEqual(solo(), [["previa", 2, "2"]])
  ponerPrevia(false)
  assert.deepEqual(anotado().map((a) => a[0]), ["cerrarPrevia"])
  derecho.props.onPressed(gesto)
  assert.deepEqual(anotado(), [])
  ponerPrevia(true)
  desmontar()
  assert.deepEqual(anotado().map((a) => a[0]).filter((n) => n === "eliminarPrevia"), ["eliminarPrevia"])
})
