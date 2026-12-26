// Los campos de fecha, hora y duración del calendario: no permiten construir un valor imposible y no
// avisan cuando es el propio código quien los rellena.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { Gtk } from "./_spin.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/calendario/calendario/campos.tsx", {
  dobles: { "ags/gtk4": { Gtk } },
})

const spins = (campo: any) => arbol(campo.widget).filter((n) => n.tipo === "SpinButton")

test("al pasar a un mes más corto el día se recorta, con bisiestos", { skip: sinAgs }, () => {
  const avisos: string[] = []
  const campo = m.crearCampoFecha("2028-03-31", (iso: string) => avisos.push(iso))
  const [dia, mes, anio] = spins(campo)
  mes.set_value(2)
  assert.equal(campo.obtener(), "2028-02-29")
  assert.equal(avisos.at(-1), "2028-02-29")
  anio.set_value(2027)
  assert.equal(campo.obtener(), "2027-02-28")
  assert.deepEqual(dia.rango(), [1, 28])
})

test("rellenar la fecha desde fuera no avisa y una fecha mala no cambia nada", { skip: sinAgs }, () => {
  const avisos: string[] = []
  const campo = m.crearCampoFecha("2027-02-10", (iso: string) => avisos.push(iso))
  campo.establecer("2027-12-31")
  assert.equal(campo.obtener(), "2027-12-31")
  campo.establecer("no es una fecha")
  assert.equal(campo.obtener(), "2027-12-31")
  assert.deepEqual(avisos, [])
})

test("la hora se escribe HH:MM, con dos dígitos también en pantalla", { skip: sinAgs }, () => {
  const avisos: string[] = []
  const campo = m.crearCampoHora("09:05", (h: string) => avisos.push(h))
  const [horas, minutos] = spins(campo)
  assert.equal(campo.obtener(), "09:05")
  assert.deepEqual([horas.rango(), minutos.rango()], [[0, 23], [0, 59]], "las ruletas no llegan a 24:60")
  horas.senales.get("output")[0]()
  assert.equal(horas.props.text, "09")
  minutos.set_value(75)
  assert.deepEqual(avisos, ["09:59"])
  campo.establecer("23:00")
  campo.establecer("xx")
  assert.equal(campo.obtener(), "23:00")
  assert.equal(avisos.length, 1)
  assert.equal(m.crearCampoHora("", () => {}).obtener(), "00:00")
})

test("la duración va en milisegundos, acotada a 23:59:59", { skip: sinAgs }, () => {
  const avisos: number[] = []
  const campo = m.crearCampoDuracion(90_400, (ms: number) => avisos.push(ms))
  assert.equal(campo.obtener(), 90_000)
  spins(campo)[2].set_value(59)
  assert.deepEqual(avisos, [119_000])
  campo.establecer(999 * 3_600_000)
  assert.equal(campo.obtener(), 86_399_000)
  campo.establecer(-5)
  assert.equal(campo.obtener(), 0)
  assert.equal(avisos.length, 1)
})

test("sin botones se ocultan los del SpinButton", { skip: sinAgs }, () => {
  const campo = m.crearCampoHora("10:00", () => {}, { mostrarBotones: false })
  assert.ok(spins(campo).every((s) => s.clases.has("sin-botones")))
  assert.ok(spins(m.crearCampoHora("10:00", () => {})).every((s) => !s.clases.has("sin-botones")))
})
