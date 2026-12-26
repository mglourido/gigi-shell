// El editor de eventos del calendario: qué borrador llega al estado al guardar, y que cancelar o
// teclear no toquen el evento original.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, emitir, porClase, pulsar, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { Gtk } from "./_spin.ts"

const [edicion, ponerEdicion] = createState(null as any)
const hecho: any[][] = []
let conflicto = false
const avisos: string[] = []
let alternarDia: () => void
let avisoTodoElDia = false

let m: any
if (!sinAgs) {
  const dobles = { "ags/gtk4": { Gtk } }
  const campos = await cargarTsx("ags/modulos/calendario/calendario/campos.tsx", { dobles })
  m = await cargarTsx("ags/modulos/calendario/calendario/FormularioEvento.tsx", {
    dobles: {
      ...dobles,
      "ags/modulos/calendario/calendario/campos": campos,
      "ags/modulos/calendario/filaFormulario": await cargarTsx("ags/modulos/calendario/filaFormulario.tsx", { dobles }),
      "ags/componentes/Interruptor": { default: (p: any) => { alternarDia = p.alAlternar; return widget("Interruptor") } },
      "ags/modulos/calendario/calendario/CampoAviso": {
        crearCampoAviso: () => ({ widget: widget("aviso"), establecerTodoElDia: (v: boolean) => { avisoTodoElDia = v } }),
      },
      "ags/modulos/calendario/google/avisoConflicto": { avisarConflicto: (t: string) => { avisos.push(t) } },
      "ags/modulos/calendario/estado": {
        edicion,
        cerrarEdicion: () => { hecho.push(["cerrar"]) },
        crearEvento: (b: any) => { hecho.push(["crear", structuredClone(b)]) },
        actualizarEvento: (id: string, b: any, base: unknown) => { hecho.push(["actualizar", id, structuredClone(b), base]); return conflicto },
      },
    },
  })
}

const borrador = (extra: object = {}) => ({
  titulo: "", todoElDia: false, color: "azul",
  inicio: { fecha: "2027-03-10", hora: "09:00" }, fin: { fecha: "2027-03-10", hora: "10:00" }, ...extra,
})

function abrir(modo: "crear" | "editar", inicial = borrador()) {
  ponerEdicion({ modo, borrador: inicial, id: modo === "editar" ? "e1" : undefined, base: "v1" })
  hecho.length = 0
  const raiz = m.FormularioEvento()
  const [titulo, ubicacion, descripcion] = arbol(raiz).filter((n) => n.clases.has("cal-form-entry"))
  const spins = arbol(raiz).filter((n) => n.tipo === "SpinButton")
  const guardar = arbol(raiz).find((n) => n.clases.has("primario"))
  const escribir = (e: any, t: string) => { e.text = t; emitir(e, "changed") }
  return {
    raiz, guardar, escribir, titulo, ubicacion, descripcion,
    // Orden en pantalla: inicio (d, m, a, h, min) y fin (d, m, a, h, min).
    diaInicio: spins[0], horaInicio: spins[3], diaFin: spins[5],
    errores: () => arbol(raiz).filter((n) => n.clases.has("cal-form-error") && n.props.visible).map((n) => n.props.label),
  }
}

test("sin título no se puede guardar, y el error no se enseña hasta intentarlo", { skip: sinAgs }, () => {
  const f = abrir("crear")
  assert.equal(f.guardar.props.sensitive, false)
  assert.deepEqual(f.errores(), [])
  emitir(f.titulo, "activate")
  assert.equal(f.errores().length, 1)
  assert.deepEqual(hecho, [])
})

test("crear entrega el borrador con lo tecleado, sin campos vacíos, y cierra", { skip: sinAgs }, () => {
  const original = borrador()
  const f = abrir("crear", original)
  f.escribir(f.titulo, "Cita inventada")
  f.escribir(f.ubicacion, "  Sala 2  ")
  f.escribir(f.descripcion, "   ")
  f.horaInicio.set_value(8)
  pulsar(porClase(f.raiz, "cal-color-swatch")[1])
  pulsar(f.guardar)
  const [[accion, b], cierre] = hecho
  assert.equal(accion, "crear")
  assert.equal(b.titulo, "Cita inventada")
  assert.equal(b.ubicacion, "Sala 2")
  assert.ok(!("descripcion" in b))
  assert.equal(b.inicio.hora, "08:00")
  assert.notEqual(b.color, "azul")
  assert.deepEqual(cierre, ["cerrar"])
  assert.equal(original.inicio.hora, "09:00", "el original no se toca")
  assert.equal(original.titulo, "")
})

test("«todo el día» quita las horas del borrador y al desmarcar las recupera", { skip: sinAgs }, () => {
  const f = abrir("crear")
  f.escribir(f.titulo, "Fiesta")
  alternarDia()
  assert.equal(avisoTodoElDia, true)
  assert.equal(f.horaInicio.props.sensitive, false)
  pulsar(f.guardar)
  assert.deepEqual([hecho[0][1].inicio, hecho[0][1].fin], [{ fecha: "2027-03-10" }, { fecha: "2027-03-10" }])

  const g = abrir("crear")
  g.escribir(g.titulo, "Fiesta")
  alternarDia()
  alternarDia()
  pulsar(g.guardar)
  assert.equal(hecho[0][1].inicio.hora, "09:00")
})

test("mover el inicio por delante del fin arrastra el fin; un fin anterior es un error", { skip: sinAgs }, () => {
  const f = abrir("crear")
  f.escribir(f.titulo, "Viaje")
  f.diaInicio.set_value(15)
  assert.equal(f.diaFin.get_value_as_int(), 15)
  f.diaFin.set_value(12)
  assert.equal(f.errores().length, 1)
  assert.equal(f.guardar.props.sensitive, false)
  emitir(f.titulo, "activate")
  assert.deepEqual(hecho, [])
})

test("editar actualiza por id contra la versión de partida y avisa si Google lo cambió", { skip: sinAgs }, () => {
  const f = abrir("editar", borrador({ titulo: "Reunión" }))
  pulsar(f.guardar)
  assert.deepEqual([hecho[0][0], hecho[0][1], hecho[0][3]], ["actualizar", "e1", "v1"])
  assert.deepEqual(avisos, [])
  conflicto = true
  pulsar(abrir("editar", borrador({ titulo: "Reunión" })).guardar)
  assert.equal(avisos.length, 1)
  assert.match(avisos[0], /«Reunión \(copia\)»/)
  conflicto = false
})

test("Cancelar solo cierra", { skip: sinAgs }, () => {
  const f = abrir("editar", borrador({ titulo: "Reunión" }))
  pulsar(porClase(f.raiz, "cal-btn").find((b) => !b.clases.has("primario")))
  assert.deepEqual(hecho, [["cerrar"]])
})
