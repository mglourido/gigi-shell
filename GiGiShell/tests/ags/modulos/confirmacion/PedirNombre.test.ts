// La tarjeta que pide el nombre nuevo al renombrar: qué acepta, qué descarta y qué deja abierto.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, creados, emitir, porClase, pulsar } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { vencer } from "../../servicios/energia/_falsos.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/confirmacion/PedirNombre.tsx", {
  dobles: {
    "ags/gtk4/app": { default: { get_monitors: () => [{ get_connector: () => "DP-1" }] } },
    "ags/gtk4": { Gdk: { KEY_Escape: 65307 } },
  },
})

const opciones = {
  icono: "x", titulo: "Renombrar", valor: "foto.png", seleccion: [0, 4] as [number, number],
  aceptar: "Renombrar", validar: (n: string) => (n.includes("/") ? "No puede llevar /" : null),
}
const cerrada = (w: any) => w.llamadas.some(([n]: [string]) => n === "destroy")

function abrir() {
  const respuesta = m.pedirNombre(opciones)
  const win = creados.filter((w) => w.tipo === "window").at(-1)
  const entrada = arbol(win).find((n) => n.clases.has("pedir-nombre-entrada"))
  const error = arbol(win).find((n) => n.clases.has("pedir-nombre-error"))
  const [cancelar, aceptar] = porClase(win, "cuenta-atras-cancelar")
  return { respuesta, win, entrada, error, cancelar, aceptar }
}

test("el campo nace con el nombre actual y la selección pedida tras el foco", { skip: sinAgs }, () => {
  const { win, entrada, cancelar } = abrir()
  assert.equal(entrada.text, "foto.png")
  emitir(win, "map")
  vencer()
  assert.deepEqual(entrada.llamadas.filter(([n]: [string]) => n !== "add_controller"),
    [["grab_focus", []], ["select_region", [0, 4]]])
  pulsar(cancelar)
})

test("Intro y el botón aceptan el nombre tecleado", { skip: sinAgs }, async () => {
  const uno = abrir()
  uno.entrada.text = "playa.png"
  emitir(uno.entrada, "activate")
  assert.equal(await uno.respuesta, "playa.png")
  assert.ok(cerrada(uno.win))

  const dos = abrir()
  dos.entrada.text = "monte.png"
  pulsar(dos.aceptar)
  assert.equal(await dos.respuesta, "monte.png")
})

test("un nombre rechazado deja la tarjeta abierta con el motivo, que se quita al teclear", { skip: sinAgs }, async () => {
  const { respuesta, win, entrada, error, aceptar } = abrir()
  entrada.text = "a/b"
  pulsar(aceptar)
  assert.ok(!cerrada(win))
  assert.equal(error.label, "No puede llevar /")
  assert.equal(error.visible, true)
  emitir(entrada, "changed")
  assert.equal(error.visible, false)
  entrada.text = "ab"
  pulsar(aceptar)
  assert.equal(await respuesta, "ab")
})

test("sin cambios, con Cancelar, con Esc o con otra petición se responde null", { skip: sinAgs }, async () => {
  const igual = abrir()
  pulsar(igual.aceptar)
  assert.equal(await igual.respuesta, null)

  const cancelado = abrir()
  pulsar(cancelado.cancelar)
  assert.equal(await cancelado.respuesta, null)

  const esc = abrir()
  const teclado = arbol(esc.win).find((n) => n.props.onKeyPressed)
  assert.equal(teclado.props.onKeyPressed(teclado, 65307), true)
  assert.equal(await esc.respuesta, null)

  const primera = abrir()
  const segunda = abrir()
  assert.equal(await primera.respuesta, null)
  pulsar(segunda.cancelar)
})
