// La cuenta atrás del botón de encendido y del apagado preventivo. Solo pinta: lo importante es que
// «Cancelar» no la quite si la cancelación falla, y que otra cuenta no cierre la que se está viendo.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { arbol, porClase, prop, pulsar } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { sinRestos } from "../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 })

const m = sinAgs ? null : await cargarTsx("ags/modulos/cuenta-atras/CuentaAtras.tsx", {
  dobles: {
    "ags/gtk4": { Gdk: { KEY_Escape: 65307 }, Astal: { Keymode: { EXCLUSIVE: "exclusivo", NONE: "nada" }, Layer: {}, WindowAnchor: {}, Exclusivity: {} } },
    "gi://AstalHyprland": { default: { get_default: () => ({ get_focused_monitor: () => ({ name: "DP-1" }) }) } },
    "ags/utilidades/fpsRecorrido": { anchoFisico: () => 0 },
  },
})

const controlador = sinAgs ? null : await import("../../../../ags/modulos/cuenta-atras/controlador.ts")
const ventana = m?.default({ get_connector: () => "DP-1" })
const otra = m?.default({ get_connector: () => "HDMI-A-1" })
const visible = () => prop(ventana, "visible")
const texto = (clase: string) => prop(porClase(ventana, clase)[0], "label")
const fraccion = () => prop(arbol(ventana).find((n) => n.clases.has("cuenta-atras-progreso")), "fraction")
const asentar = () => new Promise<void>((r) => setImmediate(r))

let cancelaciones = 0
const abrir = (extra: object = {}) => controlador!.mostrarCuentaAtras({
  accion: "apagar", segundos: 5, id: "boton", ayuda: "Vuelve a pulsar", cancelar: () => { cancelaciones++ }, ...extra,
})

test("una acción desconocida o unos segundos imposibles no abren nada", { skip: sinAgs }, () => {
  for (const extra of [{ accion: "formatear" }, { accion: "constructor" }, { segundos: 0 }, { segundos: -1 }, { segundos: NaN }]) {
    assert.equal(abrir(extra), false)
  }
  assert.equal(visible(), false)
})

test("muestra la acción y descuenta con el reloj, no contando ticks", { skip: sinAgs }, () => {
  assert.equal(abrir(), true)
  assert.equal(visible(), true)
  assert.equal(texto("cuenta-atras-titulo"), "Apagando el equipo en")
  assert.equal(texto("cuenta-atras-ayuda"), "Vuelve a pulsar")
  assert.equal(texto("cuenta-atras-numero"), "5")
  mock.timers.tick(2500)
  assert.equal(texto("cuenta-atras-numero"), "3")
  assert.equal(fraccion(), 0.5)
  controlador!.cerrarCuentaAtras("boton")
})

test("el teclado solo lo coge la ventana del monitor enfocado", { skip: sinAgs }, () => {
  abrir()
  assert.equal(prop(ventana, "keymode"), "exclusivo")
  assert.equal(prop(otra, "keymode"), "nada")
  controlador!.cerrarCuentaAtras("boton")
  assert.equal(prop(ventana, "keymode"), "nada")
})

test("de dos cuentas se ve la que acaba más tarde, y cada dueño solo cierra la suya", { skip: sinAgs }, () => {
  abrir({ id: "bateria", segundos: 60, accion: "hibernar" })
  assert.equal(abrir({ id: "boton", segundos: 5 }), true)
  assert.equal(texto("cuenta-atras-numero"), "60")
  controlador!.cerrarCuentaAtras("boton")
  assert.equal(visible(), true)
  abrir({ id: "otro", segundos: 120, accion: "suspender" })
  assert.equal(texto("cuenta-atras-titulo"), "Suspendiendo el equipo en")
  controlador!.cerrarCuentaAtras("otro")
  assert.equal(visible(), false)
})

test("si nadie la cierra, desaparece sola 2,5 s después de acabar", { skip: sinAgs }, () => {
  abrir()
  mock.timers.tick(7000)
  assert.equal(visible(), true)
  mock.timers.tick(600)
  assert.equal(visible(), false)
})

test("Cancelar y Esc piden la cancelación y solo cierran si se acepta", { skip: sinAgs }, async (t) => {
  t.mock.method(console, "error", () => {})
  abrir({ cancelar: () => Promise.reject(new Error("Hyprland no responde")) })
  pulsar(porClase(ventana, "cuenta-atras-cancelar")[0])
  await asentar()
  assert.equal(visible(), true, "la acción va a ocurrir: el aviso se queda")
  controlador!.cerrarCuentaAtras("boton")

  cancelaciones = 0
  abrir()
  const teclado = arbol(ventana).find((n) => n.props.onKeyPressed)
  assert.equal(teclado.props.onKeyPressed(teclado, 97), false)
  assert.equal(teclado.props.onKeyPressed(teclado, 65307), true)
  await asentar()
  assert.equal(cancelaciones, 1)
  assert.equal(visible(), false)
})

test("la tarjeta de un monitor que se va no deja suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => m.default({ get_connector: () => "DP-1" }))
})

test("una cancelación pendiente no se repite ni oculta una cuenta nueva del mismo dueño", { skip: sinAgs }, async () => {
  let completar!: () => void
  let peticiones = 0
  abrir({ cancelar: () => {
    peticiones++
    return new Promise<void>((resolver) => { completar = resolver })
  } })
  const boton = porClase(ventana, "cuenta-atras-cancelar")[0]
  pulsar(boton)
  pulsar(boton)
  assert.equal(peticiones, 1)
  abrir({ segundos: 60 })
  completar()
  await asentar()
  assert.equal(visible(), true)
  assert.equal(texto("cuenta-atras-numero"), "60")
  controlador!.cerrarCuentaAtras("boton")
})
