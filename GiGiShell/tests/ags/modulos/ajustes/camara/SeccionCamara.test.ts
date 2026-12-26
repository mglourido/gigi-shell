// Ajustes > Cámara montada: la fila de cada cámara, los controles de imagen y el bloqueo. Todo lo
// que toca el dispositivo es un doble.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, pulsar, universal, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, turno, vencer } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia } from "../../_dobles.ts"
import { estado } from "../_comunes.ts"

const camaras = [
  { clave: "c1", nodo: "/dev/video8", nombre: "Frontal inventada", presente: true, usb: false, preferida: false, guardados: 1 },
  { clave: "c2", nodo: "/dev/video9", nombre: "Externa inventada", presente: true, usb: true, preferida: true, guardados: 0 },
]
const controles = [
  { nombre: "brightness", tipo: "int", valor: 10, min: 0, max: 100, paso: 5, inactivo: false, opciones: [] },
  { nombre: "auto", tipo: "bool", valor: 0, inactivo: false, opciones: [] },
  { nombre: "power_line_frequency", tipo: "menu", valor: 1, inactivo: false, opciones: [{ valor: 1, etiqueta: "50 Hz" }, { valor: 2, etiqueta: "60 Hz" }] },
]

const caja = (tipo: string) => ({ children, ...props }: any) => {
  const w = widget(tipo, props)
  for (const h of [children].flat(3)) if (h) w.append(h)
  return w
}
const gtk = {
  Scale: function () { return widget("Gtk.Scale") },
  Adjustment: function (p: object) { return { ...p, value: 0 } },
}

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/ajustes/camara/SeccionCamara.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => (p as string) in gtk ? (gtk as any)[p] : Reflect.get(t, p) }) },
      "ags/componentes/Interruptor": { default: (p: any) => widget("Interruptor", p) },
      "ags/modulos/ajustes/componentes": {
        BotonAjustes: caja("button"), EncabezadoAjuste: caja("encabezado"), TarjetaAjustes: caja("tarjeta"),
        TextoInformativo: caja("texto"), TituloAjuste: caja("titulo"),
      },
      "ags/modulos/ajustes/camara/TarjetaGestos": { default: () => widget("gestos") },
      "ags/modulos/ajustes/camara/camaraDatos": {
        camarasConocidas: (l: unknown) => l, resumenFormatos: () => "720p",
        ajustarAlPaso: (v: number, c: any) => Math.round(v / c.paso) * c.paso,
      },
      "ags/servicios/camara/bloqueo": {
        alternarBloqueo: espia("bloqueo"), bloqueoDisponible: true, bloqueoOcupado: estado(false), camaraBloqueada: estado(false),
      },
      "ags/servicios/pantalla/controls": { DisplaySelect: (p: any) => widget("DisplaySelect", p) },
      "ags/utilidades/deslizador": { conectarCambioDeslizador: (escala: any, fn: unknown) => { escala.mover = fn } },
      "ags/servicios/camara/dispositivos": { camaras: estado(camaras), camaraPorClave: (k: string) => camaras.find((c) => c.clave === k) ?? null },
      "ags/servicios/camara/controles": {
        etiquetaControl: (n: string) => n,
        leerControles: async (nodo: string) => { espia("leer")(nodo); return controles },
        fijarControl: async (nodo: string, n: string, v: number) => { espia("fijar")(nodo, n, v); return true },
        restablecerControles: async (nodo: string) => { espia("restablecer")(nodo); return controles },
      },
      "ags/servicios/camara/formatos": { leerFormatos: async () => [], resolucionMaxima: () => "" },
      "ags/servicios/camara/persistencia": {
        camaraPreferida: () => ({ clave: "c1" }), estadoCamara: estado({}), fijarPreferida: espia("preferida"),
        olvidarCamara: espia("olvidar"), recordarControl: (c: any, n: string, v: number) => espia("recordar")(c.clave, n, v),
      },
      "ags/servicios/camara/vistaPrevia": { abrirVistaPrevia: (c: any) => espia("vista")(c.clave), cerrarVistaPrevia: espia("cerrarVista") },
      "ags/servicios/camara/uso": { camaraEnUso: estado(false) },
    },
  })
}

const asentar = async () => { for (let i = 0; i < 6; i++) await turno() }
const hecho = () => anotado().filter((a) => a[0] !== "leer")
let v: any
const de = (tipo: string) => arbol(v).filter((n) => n.tipo === tipo)

test("cada botón de la fila actúa sobre su cámara", { skip: sinAgs }, async () => {
  v = m.default()
  await asentar()
  const fila = porClase(v, "cam-fila")[1]
  const [preferida, probar, olvidar, seleccionar] = arbol(fila).filter((n) => n.tipo === "button")
  anotado()
  pulsar(preferida)
  pulsar(probar)
  pulsar(olvidar)
  assert.deepEqual(anotado(), [["preferida", null], ["vista", "c2"], ["olvidar", "c2"]])
  pulsar(seleccionar)
  await asentar()
  assert.deepEqual(anotado(), [["leer", "/dev/video9"]])
  pulsar(arbol(porClase(v, "cam-fila")[0]).filter((n) => n.tipo === "button")[0])
  assert.deepEqual(anotado(), [["preferida", "c1"]])
})

test("interruptor, lista y bloqueo escriben y recuerdan; restablecer además olvida", { skip: sinAgs }, async () => {
  anotado()
  const [bloqueo, auto] = de("Interruptor")
  auto.props.alAlternar()
  await asentar()
  assert.deepEqual(hecho(), [["fijar", "/dev/video9", "auto", 1], ["recordar", "c2", "auto", 1]])
  de("DisplaySelect")[0].props.onSelect("2")
  await asentar()
  assert.deepEqual(hecho(), [["fijar", "/dev/video9", "power_line_frequency", 2], ["recordar", "c2", "power_line_frequency", 2]])
  bloqueo.props.alAlternar()
  assert.deepEqual(hecho(), [["bloqueo"]])
  pulsar(de("button").at(-1)!)
  await asentar()
  assert.deepEqual(hecho(), [["restablecer", "/dev/video9"], ["olvidar", "c2"]])
})

test("arrastrar escribe al momento sin guardar y guarda al posar; al cerrar no quedan relojes", { skip: sinAgs }, async () => {
  relojes.clear()
  anotado()
  const escala = de("Gtk.Scale")[0]
  escala.mover(42)
  escala.mover(57)
  await asentar()
  assert.deepEqual(hecho(), [["fijar", "/dev/video9", "brightness", 40]], "limitado: la segunda espera")
  vencer()
  await asentar()
  const despues = hecho()
  assert.ok(despues.some((a) => a[0] === "fijar" && a[3] === 55))
  assert.deepEqual(despues.filter((a) => a[0] === "recordar"), [["recordar", "c2", "brightness", 55]])
  escala.mover(10)
  desmontar()
  assert.equal(relojes.size, 0)
  assert.ok(anotado().some((a) => a[0] === "cerrarVista"))
})
