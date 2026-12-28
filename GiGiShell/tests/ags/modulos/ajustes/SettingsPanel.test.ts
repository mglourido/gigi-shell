// La ventana de Ajustes: la sección solo se monta abierta, y se cierra con Escape o pulsando fuera
// de la lámina (no dentro).
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, universal, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { anotado, deTipo, desmontar, espia, sinRestos } from "../_dobles.ts"
import { estado } from "./_comunes.ts"

const visible = estado(false)
const seccion = estado("uno")
let nav: any

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/ajustes/SettingsPanel.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: new Proxy(universal("Gtk"), { get: (t, p) => p === "Viewport" ? class {} : Reflect.get(t, p) }), Gdk: { KEY_Escape: 27 }, Astal: universal("Astal") },
      "ags/gtk4/app": { default: {} },
      "ags/utilidades/blurSuave": { blurSuave: (_: string, v: boolean) => espia("blur")(v) },
      "ags/estado/shell": {
        settingsPanelVisible: visible, setSettingsPanelVisible: (v: boolean) => { espia("visible")(v); visible.poner(v) },
        privilegedPromptActive: estado(false), seccionAjustes: seccion, setSeccionAjustes: (s: string) => seccion.poner(s),
      },
      "ags/modulos/ajustes/panel/NavegacionAjustes": { default: (p: any) => { nav = p; return widget("nav") } },
      "ags/modulos/ajustes/panel/secciones": {
        SECCIONES_POR_ID: { uno: { label: "Uno" }, dos: { label: "Dos" } },
        crearContenidoSeccion: (s: string) => { espia("montar")(s); return widget(`seccion-${s}`) },
      },
      "ags/modulos/ajustes/componentes/TituloSeccion": { default: () => widget("titulo") },
      "ags/modulos/ajustes/preferences": { clasesFondoShell: (c: string) => [c], desplazamientoSuaveAjustes: estado(true) },
      "ags/servicios/dispositivos/tecladoVirtual": { tecladoEnPantalla: estado(false) },
      "ags/utilidades/tamanoLamina": {
        altoTeclado: () => 0, medidasLamina: () => ({ ancho: 880, alto: 700 }),
        seguirGeometriaMonitor: () => () => {}, seguirTamanoLamina: () => () => {},
      },
    },
  })
}

test("montaje perezoso, cambio de sección desde arriba y las dos formas de cerrar", { skip: sinAgs }, () => {
  anotado()
  const ventana = m.default({})
  // `<With>` del doble construye al recorrer el árbol, como quien mira la ventana.
  const montadas = () => { arbol(ventana); return anotado().filter((a) => a[0] === "montar").map((a) => a[1]) }
  assert.deepEqual(montadas(), [], "cerrado no se construye ninguna sección")
  visible.poner(true)
  assert.deepEqual(montadas(), ["uno"])

  const [desplazable] = porClase(ventana, "sp-content")
  const subidas: number[] = []
  desplazable.get_vadjustment = () => ({ set_value: (v: number) => subidas.push(v) })
  nav.seleccionar("dos")
  assert.deepEqual(montadas(), ["dos"])
  assert.deepEqual(subidas, [0])

  const tecla = deTipo(ventana, "Gtk.EventControllerKey")[0].props.onKeyPressed
  assert.equal(tecla(null, 65), false)
  assert.equal(tecla(null, 27), true)
  assert.equal(visible.get(), false)

  visible.poner(true)
  anotado()
  const [panel] = porClase(ventana, "sp-panel")
  const fondo = porClase(ventana, "sp-backdrop")[0]
  const pulsarEn = (destino: any) => {
    fondo.pick = () => destino
    deTipo(ventana, "Gtk.GestureClick")[0].props.onPressed({ get_widget: () => fondo }, 1, 0, 0)
  }
  pulsarEn(panel.hijos[0])
  assert.equal(visible.get(), true, "dentro de la lámina no cierra")
  pulsarEn(fondo)
  assert.equal(visible.get(), false)
  desmontar()
})

test("la ventana de un monitor que se va no deja suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => m.default({}))
})
