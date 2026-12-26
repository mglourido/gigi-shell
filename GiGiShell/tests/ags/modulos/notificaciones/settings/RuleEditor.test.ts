// El editor de reglas, con los controles, el registro de efectos y la validación REALES: lo que se
// pulsa y escribe es lo que se guarda, cada tipo de regla (propia, predefinida, de sistema) va a su
// almacén, y una regla inválida no se guarda.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import t from "../../../../../ags/textos/ajustes/notificaciones.json" with { type: "json" }

let m: any, EFECTOS: any[], blankRule: any
if (!sinAgs) {
  const dobles: Record<string, any> = {
    "ags/modulos/notificaciones/rules/rulesStore": {
      upsertUserRule: espia("guardar"), removeUserRule: espia("borrar"),
      setBuiltinOverride: espia("sobrescribir"), clearBuiltinOverride: espia("revertir"),
    },
    "ags/modulos/notificaciones/rules/sistemaStore": {
      fijarEfectosEvento: espia("efectosSistema"), restaurarEvento: espia("restaurarSistema"),
    },
    "ags/modulos/notificaciones/sonido/CampoRutaAudio": {
      crearCampoRutaAudio: (p: any) => ({ widget: { tipo: "rutaAudio", props: { alCambiar: p.alCambiar }, clases: new Set(), hijos: [], senales: new Map(), llamadas: [] } }),
    },
  }
  const RUTA = "ags/modulos/notificaciones/settings"
  const cargar = async (n: string) => (dobles[`${RUTA}/${n}`] = await cargarTsx(`${RUTA}/${n}.tsx`, { dobles }))
  for (const n of ["ControlesEditor", "ColorPicker", "CamposReescritura", "CampoCoincidencia", "controlesEfecto", "EfectosEditor"]) await cargar(n)
  m = await cargar("RuleEditor")
  EFECTOS = (await import("../../../../../ags/modulos/notificaciones/rules/efectos/index.ts")).EFECTOS
  blankRule = (await import("../../../../../ags/modulos/notificaciones/settings/ruleFactory.ts")).blankRule
}

let cerrado = 0
const abrir = (regla: any) => { cerrado = 0; const v = m.default({ rule: regla, onClose: () => { cerrado++ } }); anotado(); return v }
const guardar = (v: any) => { pulsar(porClase(v, "re-save")[0]); return anotado() }
const guardada = (v: any) => guardar(v)[0][1] as any
const escribir = (entry: any, texto: string) => { entry.text = texto; entry.props.onChanged(entry) }

/** La rama de un campo del editor, a partir de su rótulo (en la reescritura comparte fila con un botón). */
function campo(v: any, titulo: string) {
  const rotulos = porClase(v, "re-field-label").filter((l) => valor(l.props.label) === titulo)
  assert.equal(rotulos.length, 1, titulo)
  const fila = rotulos[0].padre
  return fila.hijos[1]?.tipo === "button" ? fila.padre : fila
}

test("nombre, coincidencias y activa: lo escrito es lo que se guarda", { skip: sinAgs }, () => {
  const v = abrir(blankRule("user.1"))
  assert.ok(textos(v).includes(t.editor.titulos.nueva))
  escribir(deTipo(campo(v, t.editor.titulos.nombre), "Gtk.Entry")[0], "Mi regla")
  const app = campo(v, t.editor.titulos.aplicacion)
  escribir(deTipo(app, "Gtk.Entry")[0], "Chat")
  pulsar(boton(app, t.editor.operadores.igual))
  const titulo = campo(v, t.editor.titulos.titulo)
  escribir(deTipo(titulo, "Gtk.Entry")[0], "hola")
  const cuerpo = campo(v, t.editor.titulos.cuerpo)
  escribir(deTipo(cuerpo, "Gtk.Entry")[0], "algo")
  escribir(deTipo(cuerpo, "Gtk.Entry")[0], "")
  pulsar(boton(v, t.editor.acciones.activa))
  assert.ok(textos(v).includes(t.editor.acciones.inactiva))
  const r = guardada(v)
  assert.equal(r.name, "Mi regla")
  assert.equal(r.enabled, false)
  assert.deepEqual(r.match, { app: { op: "equals", value: "Chat", ci: undefined }, summary: { op: "contains", value: "hola" } })
  assert.equal(cerrado, 1)
  desmontar()
})

test("cada efecto del registro se puede poner desde el editor y queda en la regla", { skip: sinAgs }, () => {
  const v = abrir(blankRule("user.2"))
  escribir(deTipo(campo(v, t.editor.titulos.aplicacion), "Gtk.Entry")[0], "Chat")
  const avanzado = porClase(v, "re-advanced-toggle")
  if (avanzado.length) pulsar(avanzado[0])
  const puestos = new Set<string>()
  for (const def of EFECTOS) {
    const e = def.editor
    if (e.tipo === "interruptor") {
      pulsar(boton(v, e.etiqueta))
      puestos.add(def.clave)
    } else if (e.tipo === "opciones") {
      const opcion = e.opciones.find((o: any) => o.valor !== undefined)
      pulsar(boton(campo(v, e.titulo), opcion.etiqueta))
      puestos.add(def.clave)
    } else if (e.tipo === "duracion") {
      escribir(deTipo(campo(v, e.titulo), "Gtk.Entry")[0], "5s")
      puestos.add(def.clave)
    } else if (e.tipo === "color") {
      pulsar(porClase(campo(v, e.titulo), "cp-swatch")[0])
      puestos.add(def.clave)
    } else if (e.tipo === "ruta-audio") {
      deTipo(v, "rutaAudio")[0].props.alCambiar("/inventado/aviso.oga")
      puestos.add(def.clave)
    } else if (e.tipo === "condiciones") {
      const [primera] = porClase(campo(v, e.titulo), "re-toggle")
      pulsar(primera)
      assert.ok(tiene(primera, "active"), e.titulo)
      puestos.add(def.clave)
    } else if (e.tipo === "reescritura") {
      escribir(deTipo(campo(v, t.editor.titulos.nuevoTitulo), "Gtk.Entry")[0], "Nuevo {summary}")
      puestos.add(def.clave)
    } else assert.fail(`tipo de efecto sin probar: ${e.tipo}`)
  }
  const r = guardada(v)
  assert.deepEqual(Object.keys(r.effects).sort(), [...puestos].sort())
  assert.deepEqual(r.effects.rewrite, { summary: "Nuevo {summary}" })
  desmontar()
})

test("interruptores, reescritura y duración se quitan al deshacerlos", { skip: sinAgs }, () => {
  const v = abrir(blankRule("user.3"))
  escribir(deTipo(campo(v, t.editor.titulos.aplicacion), "Gtk.Entry")[0], "Chat")
  const def = EFECTOS.find((d) => d.editor.tipo === "interruptor")
  pulsar(boton(v, def.editor.etiqueta))
  assert.ok(tiene(boton(v, def.editor.etiqueta), "active"))
  pulsar(boton(v, def.editor.etiqueta))
  const nombre = campo(v, t.editor.titulos.nombreApp)
  pulsar(boton(nombre, t.editor.acciones.quitarNombre))
  assert.equal(valor(deTipo(nombre, "Gtk.Entry")[0].props.sensitive), false)
  pulsar(boton(nombre, t.editor.acciones.quitarNombre))
  const dur = EFECTOS.find((d) => d.editor.tipo === "duracion")
  const entradaDur = deTipo(campo(v, dur.editor.titulo), "Gtk.Entry")[0]
  escribir(entradaDur, "3s")
  escribir(entradaDur, "  ")
  const picker = porClase(v, "cp")[0]
  if (picker) {
    escribir(deTipo(picker, "Gtk.Entry")[0], "#ABCDEF")
    escribir(deTipo(picker, "Gtk.Entry")[0], "no-es-color")
    pulsar(porClase(picker, "cp-auto")[0])
  }
  assert.deepEqual(guardada(v).effects, { [def.clave]: false }, "el interruptor apagado queda en false; el resto se borra")
  desmontar()
})

test("una regla inválida no se guarda y lo explica; al corregir se va el error", { skip: sinAgs }, () => {
  const v = abrir(blankRule("user.4"))
  const app = campo(v, t.editor.titulos.aplicacion)
  pulsar(boton(app, t.editor.operadores.expresionRegular))
  escribir(deTipo(app, "Gtk.Entry")[0], "(sin cerrar")
  assert.deepEqual(guardar(v), [])
  assert.equal(cerrado, 0)
  const error = () => porClase(v, "re-error")[0]
  assert.equal(valor(error().props.visible), true)
  assert.ok(valor(error().props.label).length > 0)
  escribir(deTipo(app, "Gtk.Entry")[0], "bien")
  assert.equal(valor(error().props.visible), false)
  desmontar()
})

test("guardar y borrar van al almacén de cada tipo de regla", { skip: sinAgs }, () => {
  const base = { id: "r", name: "R", enabled: true, priority: 1, match: { app: { op: "equals", value: "x" } }, effects: { suppress: true } }
  const caso = (regla: any) => {
    const v = abrir(regla)
    const alGuardar = guardar(v).map((a) => a[0])
    pulsar(porClase(v, "re-delete")[0])
    const alBorrar = anotado()
    pulsar(porClase(v, "ns-back-btn")[0])
    assert.equal(cerrado, 3)
    desmontar()
    return [alGuardar, alBorrar]
  }
  assert.deepEqual(caso({ ...base, source: "user" }), [["guardar"], [["borrar", "r"]]])
  assert.deepEqual(caso({ ...base, source: "builtin" }), [["sobrescribir"], [["revertir", "r"]]])
  assert.deepEqual(caso({ ...base, source: "system", match: { event: { op: "equals", value: "evento.x" } } }),
    [["efectosSistema"], [["restaurarSistema", "evento.x"]]])
})
