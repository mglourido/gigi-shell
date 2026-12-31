// El menú de energía: cada botón lanza SU orden y cierra; Escape y el clic fuera cierran sin ejecutar
// nada; y lo que se oculta en Ajustes desaparece del menú.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, pulsar, textos, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { ejecutados } from "../../servicios/energia/_falsos.ts"
import { anotado, boton, deTipo, espia, sinRestos } from "../_dobles.ts"

const [visible] = createState(false)
const [ocultas, ponerOcultas] = createState([] as string[])

let m: any, barra: any, teclado: any
if (!sinAgs) {
  const dobles = {
    "ags/gtk4": { Gdk: { KEY_Escape: 65307 } },
    "ags/estado/shell": {
      closeAllPanels: espia("cerrar"), powerMenuVisible: visible, openPowerMenu: espia("abrirMenu"),
      panelAutoClose: () => ({ onEnter() {}, onLeave() {} }),
    },
    "ags/servicios/energia/powerState": { sfSustituirReal: { get: () => false } },
    "ags/servicios/energia/suspensionFalsa": {
      alternarSuspensionFalsa: espia("suspensionFalsa"), entrarSuspensionFalsa: async () => {},
    },
    "ags/utilidades/blurSuave": { blurSuave() {} },
    "ags/modulos/ajustes/preferences": { accionesEnergiaOcultas: ocultas },
    "ags/servicios/dispositivos/tecladoVirtual": { alternarVisibilidadTeclado: espia("teclado") },
  }
  const BotonAccion = await cargarTsx("ags/modulos/menu-energia/BotonAccion.tsx", { dobles })
  m = await cargarTsx("ags/modulos/menu-energia/MenuEnergia.tsx", {
    dobles: { ...dobles, "ags/modulos/menu-energia/BotonAccion": BotonAccion },
  })
  barra = await cargarTsx("ags/modulos/barra/controles/BotonMenuEnergia.tsx", { dobles })
  teclado = await cargarTsx("ags/modulos/barra/controles/BotonTecladoVirtual.tsx", { dobles })
}

const etiquetas = ["Bloquear", "Salir", "Suspender", "Suspensión falsa", "Apagar", "Hibernar", "Reiniciar"]

test("cada botón del menú lanza su orden y cierra los paneles", { skip: sinAgs }, () => {
  const v = m.default({})
  const esperado: Record<string, RegExp> = {
    Bloquear: /bloquear\.sh/, Salir: /hl\.dsp\.exit\(\)/, Suspender: /accion-energia\.sh,suspend/,
    Apagar: /accion-energia\.sh,poweroff/,
    Hibernar: /accion-energia\.sh,hibernate/, Reiniciar: /accion-energia\.sh,reboot/,
  }
  for (const etiqueta of etiquetas) {
    ejecutados.length = 0
    anotado()
    pulsar(boton(v, etiqueta))
    if (etiqueta === "Suspensión falsa") {
      assert.deepEqual(anotado(), [["suspensionFalsa"], ["cerrar"]])
      assert.deepEqual(ejecutados, [])
      continue
    }
    assert.equal(ejecutados.length, 1, etiqueta)
    assert.match(String(ejecutados[0]), esperado[etiqueta], etiqueta)
    assert.deepEqual(anotado(), [["cerrar"]], etiqueta)

  }
})

test("Escape cierra sin ejecutar nada; otra tecla sigue su camino", { skip: sinAgs }, () => {
  const v = m.default({})
  ejecutados.length = 0
  anotado()
  const teclas = deTipo(v, "Gtk.EventControllerKey")[0]
  assert.equal(teclas.props.onKeyPressed(null, 97), false)
  assert.deepEqual(anotado(), [])
  assert.equal(teclas.props.onKeyPressed(null, 65307), true)
  assert.deepEqual([anotado(), ejecutados], [[["cerrar"]], []])
})

test("el clic fuera del panel cierra; dentro no", { skip: sinAgs }, () => {
  const v = m.default({})
  const panel = deTipo(v, "box").find((b) => b.clases.has("power-menu-container"))!
  const clic = deTipo(v, "Gtk.GestureClick")[0]
  const dentro = widget("hijo")
  dentro.padre = panel
  const fondo = widget("fondo")
  let tocado: any = dentro
  fondo.pick = () => tocado
  const gesto = { get_widget: () => fondo }
  anotado()
  clic.props.onPressed(gesto, 1, 0, 0)
  assert.deepEqual(anotado(), [])
  tocado = fondo
  clic.props.onPressed(gesto, 1, 0, 0)
  assert.deepEqual(anotado(), [["cerrar"]])
})

test("lo oculto en Ajustes no sale, y ocultarlo todo deja al menos una acción", { skip: sinAgs }, () => {
  const v = m.default({})
  const vistas = () => textos(v, false).filter((t) => etiquetas.includes(t))
  assert.deepEqual(vistas(), etiquetas.filter((e) => vistas().includes(e)))
  assert.equal(vistas().length, 7)
  ponerOcultas(["shutdown", "reboot"])
  assert.deepEqual(vistas(), ["Bloquear", "Salir", "Suspender", "Suspensión falsa", "Hibernar"])
  ponerOcultas(["lock", "logout", "suspend", "fake-suspend", "shutdown", "hibernate", "reboot"])
  assert.equal(vistas().length, 1)
  ponerOcultas([])
})

test("los botones de la barra abren el menú de energía y alternan el teclado en pantalla", { skip: sinAgs }, () => {
  anotado()
  pulsar(barra.default())
  pulsar(teclado.default())
  assert.deepEqual(anotado(), [["abrirMenu"], ["teclado"]])
})

test("el menú de un monitor que se va no deja suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => m.default({}))
})
