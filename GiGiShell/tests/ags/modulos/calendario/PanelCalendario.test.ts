// El panel del calendario: las pestañas, Escape (primero el formulario, luego el panel) y el
// formulario que se monta al editar. Sus vistas son dobles; aquí solo se prueba el panel.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, tiene, universal, valor, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { relojes, vencer } from "../../servicios/energia/_falsos.ts"
import { anotado, deTipo, desmontar, espia, sinRestos } from "../_dobles.ts"
import { estado } from "../ajustes/_comunes.ts"

const visible = estado(false)
const seccion = estado("calendario")
const edicion = estado(null as object | null)
const botones: any[] = []
const pilas: any[] = []

const gtk: Record<string, unknown> = Object.fromEntries(["Box", "Label", "Overlay"].map((t) => [t, function (p?: object) { return widget(`Gtk.${t}`, p) }]))
gtk.Button = function () { const b = widget("button"); botones.push(b); return b }
gtk.Stack = function () {
  const s = widget("Gtk.Stack")
  s.add_named = (hijo: unknown) => s.append(hijo)
  pilas.push(s)
  return s
}
const vista = (nombre: string) => () => widget(nombre)

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/calendario/PanelCalendario.tsx", {
    dobles: {
      "ags/gtk4": {
        Gtk: new Proxy(universal("Gtk"), { get: (t, p) => (p as string) in gtk ? gtk[p as string] : Reflect.get(t, p) }),
        Gdk: { KEY_Escape: 27 }, Astal: { WindowAnchor: {}, Layer: {}, Exclusivity: {}, Keymode: { NONE: "ninguno", ON_DEMAND: "a demanda" } },
      },
      "ags/gtk4/app": { default: {} },
      "ags/estado/shell": {
        calendarVisible: visible, setCalendarVisible: (v: boolean) => { espia("visible")(v); visible.poner(v) },
        panelAutoClose: () => ({ onEnter: espia("entra"), onLeave: espia("sale") }),
      },
      "ags/modulos/ajustes/preferences": { barTopMargin: () => 0, clasesFondoShell: (c: string) => [c] },
      "ags/utilidades/inputRegion": { clipWindowInputToContent: () => () => {} },
      "ags/modulos/calendario/calendario/VistaMes": { VistaMes: vista("mes") },
      "ags/modulos/calendario/calendario/AgendaDia": { AgendaDia: vista("agenda") },
      "ags/modulos/calendario/calendario/FormularioEvento": { FormularioEvento: vista("formulario") },
      "ags/modulos/calendario/reloj/VistaReloj": { VistaReloj: vista("reloj") },
      "ags/modulos/calendario/google/EstadoGoogle": { EstadoGoogle: vista("google") },
      "ags/modulos/calendario/formularioEnOverlay": { crearFormularioEnOverlay: () => ({ montar: espia("montar"), desmontar: espia("desmontar"), montado: () => false }) },
      "ags/modulos/calendario/estado": {
        seccionActiva: seccion, establecerSeccionActiva: (s: string) => seccion.poner(s),
        edicion, cerrarEdicion: () => { espia("cerrarEdicion")(); edicion.poner(null) },
      },
    },
  })
}

test("pestañas, formulario al editar y Escape en dos pasos", { skip: sinAgs }, () => {
  const ventana = m.default({})
  const [calendario, reloj] = botones
  for (const [boton, nombre] of [[reloj, "reloj"], [calendario, "calendario"]] as const) {
    pulsar(boton)
    assert.equal(seccion.get(), nombre)
    assert.equal(pilas[0].props.visible_child_name, nombre)
    assert.ok(tiene(boton, "active"))
  }
  const teclado = () => valor(ventana.props.keymode)
  const [raton] = deTipo(ventana, "Gtk.EventControllerMotion")
  const sinTeclado = teclado()
  anotado()
  visible.poner(true)
  raton.props.onEnter()
  assert.notEqual(teclado(), sinTeclado, "con el puntero encima se puede escribir")
  raton.props.onLeave()
  assert.deepEqual(anotado().map((a) => a[0]), ["entra", "sale"])
  edicion.poner({ id: 1 })
  assert.deepEqual(anotado().map((a) => a[0]), ["montar"])
  const tecla = deTipo(ventana, "Gtk.EventControllerKey")[0].props.onKeyPressed
  assert.equal(tecla(null, 65), false)
  assert.equal(tecla(null, 27), true)
  assert.deepEqual(anotado().map((a) => a[0]), ["cerrarEdicion", "desmontar"])
  assert.equal(tecla(null, 27), true)
  assert.deepEqual(anotado(), [["visible", false]])
  vencer()
  relojes.clear()
  visible.poner(true)
  desmontar()
  assert.equal(relojes.size, 0, "destruir a media animación no deja temporizadores")
})

test("el calendario de un monitor que se va no deja suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => m.default({}))
})
