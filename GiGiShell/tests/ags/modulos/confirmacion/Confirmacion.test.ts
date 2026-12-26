// La tarjeta «¿Seguro?» protege acciones sin vuelta atrás: solo el botón de la acción confirma.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, creados, emitir, porClase, pulsar, textos } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"

const monitores: object[] = [{ get_connector: () => "DP-1" }]
const m = sinAgs ? null : await cargarTsx("ags/modulos/confirmacion/Confirmacion.tsx", {
  dobles: {
    "ags/gtk4/app": { default: { get_monitors: () => monitores } },
    "ags/gtk4": { Gdk: { KEY_Escape: 65307 } },
  },
})

const opciones = { icono: "x", titulo: "¿Desinstalar?", detalle: "Se borrará", aceptar: "Desinstalar" }
const ventanas = () => creados.filter((w) => w.tipo === "window")
const cerrada = (w: any) => w.llamadas.some(([n]: [string]) => n === "destroy")

function abrir() {
  const respuesta = m.pedirConfirmacion(opciones)
  const win = ventanas().at(-1)
  const [cancelar, aceptar] = porClase(win, "cuenta-atras-cancelar")
  return { respuesta, win, cancelar, aceptar }
}

test("el botón de la acción confirma y cierra la ventana", { skip: sinAgs }, async () => {
  const { respuesta, win, aceptar } = abrir()
  assert.deepEqual(textos(win).filter((t) => t !== "x"), ["¿Desinstalar?", "Se borrará", "Cancelar", "Desinstalar"])
  assert.ok(win.llamadas.some(([n]: [string]) => n === "present"))
  pulsar(aceptar)
  assert.equal(await respuesta, true)
  assert.ok(cerrada(win))
})

test("cancelar y Esc responden que no; otra tecla no hace nada", { skip: sinAgs }, async () => {
  const uno = abrir()
  pulsar(uno.cancelar)
  assert.equal(await uno.respuesta, false)

  const dos = abrir()
  const teclado = arbol(dos.win).find((n) => n.props.onKeyPressed)
  assert.equal(teclado.props.onKeyPressed(teclado, 65293), false, "Intro no es un botón por defecto")
  assert.ok(!cerrada(dos.win))
  assert.equal(teclado.props.onKeyPressed(teclado, 65307), true)
  assert.equal(await dos.respuesta, false)
})

test("el foco nace en Cancelar", { skip: sinAgs }, () => {
  const { win, cancelar, aceptar } = abrir()
  emitir(win, "map")
  assert.ok(cancelar.llamadas.some(([n]: [string]) => n === "grab_focus"))
  assert.ok(!aceptar.llamadas.some(([n]: [string]) => n === "grab_focus"))
  pulsar(cancelar)
})

test("una petición nueva responde «no» a la que estaba abierta", { skip: sinAgs }, async () => {
  const primera = abrir()
  const segunda = abrir()
  assert.equal(await primera.respuesta, false)
  assert.ok(cerrada(primera.win))
  pulsar(segunda.aceptar)
  assert.equal(await segunda.respuesta, true)
})

test("sin monitor o si la tarjeta no se puede construir, la respuesta es no", { skip: sinAgs }, async (t) => {
  t.mock.method(console, "error", () => {})
  const uno = monitores.pop()!
  assert.equal(await m.pedirConfirmacion(opciones), false)
  monitores.push(uno)
  assert.equal(await m.pedirConfirmacion({ ...opciones, get titulo(): string { throw new Error("rota") } }), false)
})
