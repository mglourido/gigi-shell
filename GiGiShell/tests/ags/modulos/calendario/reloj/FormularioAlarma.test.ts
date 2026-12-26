// El editor de alarmas: con días marcados es semanal y sin ellos puntual, sin campos huérfanos.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, emitir, porClase, pulsar, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { Gtk } from "../calendario/_spin.ts"

const hecho: any[][] = []
let sonido = ""

let m: any
if (!sinAgs) {
  const dobles = { "ags/gtk4": { Gtk } }
  m = await cargarTsx("ags/modulos/calendario/reloj/FormularioAlarma.tsx", {
    dobles: {
      ...dobles,
      "ags/modulos/calendario/calendario/campos": await cargarTsx("ags/modulos/calendario/calendario/campos.tsx", { dobles }),
      "ags/modulos/calendario/filaFormulario": await cargarTsx("ags/modulos/calendario/filaFormulario.tsx", { dobles }),
      "ags/modulos/calendario/reloj/estadoReloj": {
        generarIdAlarma: () => "nueva",
        anadirAlarma: (a: object) => { hecho.push(["anadir", a]) },
        actualizarAlarma: (id: string, a: object) => { hecho.push(["actualizar", id, a]) },
      },
      "ags/modulos/notificaciones/sonido/CampoRutaAudio": {
        crearCampoRutaAudio: () => ({ widget: widget("sonido"), obtener: () => sonido }),
      },
    },
  })
}

function abrir(alarma: object | null) {
  hecho.length = 0
  let cerrado = 0
  const raiz = m.FormularioAlarma({ alarma, alCerrar: () => { cerrado++ } })
  const dias = arbol(raiz).filter((n) => n.clases.has("reloj-dia"))
  const spins = arbol(raiz).filter((n) => n.tipo === "SpinButton")
  const guardar = arbol(raiz).find((n) => n.clases.has("primario"))
  // La fila de la fecha es la que contiene el campo de tres spins.
  const filaFecha = porClase(raiz, "cal-campo-fecha")[0].padre
  const marcar = (i: number, v: boolean) => { dias[i].active = v; emitir(dias[i], "toggled") }
  return { raiz, dias, spins, guardar, filaFecha, marcar, cerrado: () => cerrado }
}

test("una alarma nueva sin días es puntual, sin etiqueta y con el sonido por defecto", { skip: sinAgs }, () => {
  const f = abrir(null)
  pulsar(f.guardar)
  const [[accion, a]] = hecho
  assert.equal(accion, "anadir")
  assert.deepEqual(Object.keys(a).sort(), ["activa", "etiqueta", "fecha", "hora", "id", "sonido", "tipo"])
  assert.deepEqual([a.id, a.tipo, a.hora, a.activa, a.sonido], ["nueva", "puntual", "07:00", true, undefined])
  assert.match(a.fecha, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(f.cerrado(), 1)
})

test("con días marcados es semanal, ordenada, y la fecha se oculta", { skip: sinAgs }, () => {
  const f = abrir(null)
  f.marcar(4, true)
  f.marcar(0, true)
  assert.equal(f.filaFecha.props.visible, false)
  sonido = "/datos/inventados/timbre.oga"
  pulsar(f.guardar)
  sonido = ""
  const [[, a]] = hecho
  assert.deepEqual([a.tipo, a.dias, a.sonido, "fecha" in a], ["semanal", [0, 4], "/datos/inventados/timbre.oga", false])
  f.marcar(4, false)
  f.marcar(0, false)
  assert.equal(f.filaFecha.props.visible, true)
})

test("editar reemplaza la alarma entera y conserva que estuviera apagada", { skip: sinAgs }, () => {
  const f = abrir({ id: "a1", tipo: "semanal", dias: [2], hora: "06:30", etiqueta: "Gimnasio", activa: false })
  assert.deepEqual(f.dias.map((d) => d.get_active()), [false, false, true, false, false, false, false])
  f.marcar(2, false)
  pulsar(f.guardar)
  const [[accion, id, a]] = hecho
  assert.deepEqual([accion, id, a.tipo, a.hora, a.etiqueta, a.activa, "dias" in a],
    ["actualizar", "a1", "puntual", "06:30", "Gimnasio", false, false])
})
