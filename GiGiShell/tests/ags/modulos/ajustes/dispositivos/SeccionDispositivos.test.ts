// Ajustes > Dispositivos: cada interruptor, deslizador y desplegable escribe SU ajuste (de ahí sale la
// config de entrada de Hyprland), el restablecer pide confirmar e impresoras/Fn/teclado virtual llaman
// a su servicio. Nada real: el servicio es un doble.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, encendido, estado, interruptor, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/dispositivos.json" with { type: "json" }

const inicial = {
  sensitivity: 0, accelProfile: "adaptive", mouseScrollFactor: 1, forceNoAccel: false, leftHanded: false,
  mouseNaturalScroll: false, touchpadScrollFactor: 1, touchpadNaturalScroll: false, tapToClick: false,
  tapButtonMap: "lrm", disableWhileTyping: false, clickfinger: false, middleEmulation: false, dragLock: false,
  kbLayout: "es", kbVariant: "", repeatRate: 25, repeatDelay: 600, numlock: false, tecladoVirtual: false,
  temaCursor: "perdido", tamanoCursor: 24, followMouse: 1, warpCambioMonitor: 0,
}
const ajustes = estado({ ...inicial } as any)
const impresion = estado({ available: true, active: true, enabled: true })
const ocupada = estado(false)
const fnOcupado = estado(false)

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/dispositivos/service": {
      deviceSettings: ajustes, resetDeviceSettings: espia("restablecer"),
      updateDeviceSettings: (p: object) => { espia("guardar")(p); ajustes.poner({ ...ajustes(), ...p }) },
      varianteValida: (l: string, v: string) => v === "" || (v === "dvorak" && l === "us"),
    },
    "ags/servicios/dispositivos/teclasFn": {
      teclasFnEstandar: estado(false), teclasFnDisponible: estado(true), teclasFnOcupado: fnOcupado,
      refrescarTeclasFn: espia("leerFn"), alternarTeclasFn: espia("alternarFn"),
    },
    "ags/servicios/dispositivos/tecladoVirtual": { tecladoVirtualInstalado: () => true },
    "ags/servicios/dispositivos/printers": {
      printerStatus: impresion, printerBusy: ocupada, refresh: espia("leerImpresoras"),
      setCupsEnabled: espia("cups"), openCupsWeb: espia("web"),
    },
    "ags/servicios/dispositivos/cursores": { temasHyprcursorDisponibles: () => [{ nombre: "Claro" }] },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: (d: any, fn: unknown) => { d.cambiar = fn } },
  })
  m = await cargarTsx("ags/modulos/ajustes/dispositivos/SeccionDispositivos.tsx", { dobles: comunes })
}

const INTERRUPTORES: Record<string, [string, string][]> = {
  raton: [[t.raton.movimientoSinAceleracion.titulo, "forceNoAccel"], [t.raton.modoZurdo.titulo, "leftHanded"],
    [t.raton.desplazamientoNatural.titulo, "mouseNaturalScroll"]],
  touchpad: [[t.touchpad.desplazamientoNatural.titulo, "touchpadNaturalScroll"],
    [t.touchpad.tocarParaClic.titulo, "tapToClick"], [t.touchpad.desactivarMientrasEscribe.titulo, "disableWhileTyping"],
    [t.touchpad.clicPorDedos.titulo, "clickfinger"], [t.touchpad.emularBotonCentral.titulo, "middleEmulation"],
    [t.touchpad.bloqueoArrastre.titulo, "dragLock"]],
  teclado: [[t.teclado.bloqueoNumerico.titulo, "numlock"], [t.teclado.tecladoVirtual.titulo, "tecladoVirtual"]],
}
const DESPLEGABLES: [string, string, string, unknown][] = [
  ["raton", t.raton.aceleracion.titulo, "accelProfile", "flat"],
  ["raton", t.puntero.foco.titulo, "followMouse", 3],
  ["raton", t.puntero.cambioMonitor.titulo, "warpCambioMonitor", 2],
  ["raton", t.puntero.tema.titulo, "temaCursor", "Claro"],
  ["touchpad", t.touchpad.mapaToques.titulo, "tapButtonMap", "lmr"],
  ["teclado", t.teclado.distribucion.titulo, "kbLayout", "us"],
  ["teclado", t.teclado.variante.titulo, "kbVariant", "dvorak"],
]
const DESLIZADORES: Record<string, [string, number, number][]> = {
  raton: [["sensitivity", 0.12, 0.1], ["mouseScrollFactor", 1.54, 1.5], ["tamanoCursor", 31.6, 32]],
  touchpad: [["touchpadScrollFactor", 2.04, 2]],
  teclado: [["repeatRate", 30.4, 30], ["repeatDelay", 474, 450]],
}

test("interruptores de ratón, touchpad y teclado: cada uno el suyo", { skip: sinAgs }, () => {
  for (const [vista, lista] of Object.entries(INTERRUPTORES)) {
    const v = m.default({ vista })
    for (const [titulo, clave] of lista) {
      anotado()
      alternar(v, titulo)
      assert.deepEqual(anotado(), [["guardar", { [clave]: true }]], titulo)
      assert.equal(encendido(interruptor(v, titulo)), true, titulo)
      alternar(v, titulo)
      assert.deepEqual(anotado(), [["guardar", { [clave]: false }]], titulo)
    }
    desmontar()
  }
})

test("desplegables: guardan el valor de su tipo y descartan lo que no está en la lista", { skip: sinAgs }, () => {
  for (const [vista, titulo, clave, elegido] of DESPLEGABLES) {
    const v = m.default({ vista })
    const d = junto(v, titulo, (n) => n.tipo === "DisplaySelect")
    anotado()
    d.props.onSelect("no-existe")
    assert.deepEqual(anotado(), [], titulo)
    d.props.onSelect(String(elegido))
    assert.deepEqual(anotado(), [["guardar", { [clave]: elegido }]], titulo)
    desmontar()
  }
  ajustes.poner({ ...inicial })
  const v = m.default({ vista: "teclado" })
  const variante = junto(v, t.teclado.variante.titulo, (n) => n.tipo === "DisplaySelect")
  assert.deepEqual(valor(variante.props.options).map((o: any) => o.value), [""], "con «es» no hay dvorak")
  desmontar()
  const raton = m.default({ vista: "raton" })
  const tema = junto(raton, t.puntero.tema.titulo, (n) => n.tipo === "DisplaySelect")
  assert.deepEqual(valor(tema.props.options).map((o: any) => o.value), ["", "perdido", "Claro"],
    "el tema guardado que ya no está instalado sigue en la lista")
  desmontar()
})

test("deslizadores: redondean a su paso y siguen al ajuste", { skip: sinAgs }, () => {
  ajustes.poner({ ...inicial })
  for (const [vista, lista] of Object.entries(DESLIZADORES)) {
    const v = m.default({ vista })
    const escalas = deTipo(v, "Gtk.Scale")
    assert.equal(escalas.length, lista.length, vista)
    lista.forEach(([clave, crudo, guardado], i) => {
      anotado()
      escalas[i].cambiar(crudo)
      const [[, parche]] = anotado() as any
      assert.deepEqual(Object.keys(parche), [clave])
      assert.ok(Math.abs(parche[clave] - guardado) < 1e-9, `${clave}: ${parche[clave]}`)
      assert.equal(escalas[i].props.adjustment.value, parche[clave])
    })
    desmontar()
  }
  ajustes.poner({ ...inicial })
})

test("restablecer pide una segunda pulsación", { skip: sinAgs }, () => {
  const v = m.default({ vista: "raton" })
  anotado()
  pulsar(boton(v, t.restablecer.boton))
  assert.deepEqual(anotado(), [])
  pulsar(boton(v, t.restablecer.confirmar))
  assert.deepEqual(anotado(), [["restablecer"]])
  assert.ok(textos(v).includes(t.restablecer.boton))
  desmontar()
})

test("teclas Fn: se leen al abrir y el interruptor las cambia", { skip: sinAgs }, () => {
  anotado()
  const v = m.default({ vista: "teclado" })
  assert.deepEqual(anotado(), [["leerFn"]])
  alternar(v, t.teclado.teclasFn.titulo)
  assert.deepEqual(anotado(), [["alternarFn"]])
  fnOcupado.poner(true)
  assert.equal(valor(interruptor(v, t.teclado.teclasFn.titulo).props.sensitive), false)
  fnOcupado.poner(false)
  desmontar()
})

test("impresoras: consultar, activar o apagar y abrir la web de CUPS", { skip: sinAgs }, () => {
  anotado()
  const v = m.default({ vista: "impresoras" })
  assert.deepEqual(anotado(), [["leerImpresoras"]])
  const sw = () => interruptor(v, t.impresoras.servicio.titulo)
  alternar(v, t.impresoras.servicio.titulo)
  impresion.poner({ available: true, active: false, enabled: false })
  alternar(v, t.impresoras.servicio.titulo)
  assert.deepEqual(anotado(), [["cups", false], ["cups", true]])
  assert.equal(textos(v).includes(t.impresoras.configuracion.abrir), false)
  ocupada.poner(true)
  alternar(v, t.impresoras.servicio.titulo)
  assert.deepEqual(anotado(), [], "ocupado no repite la orden")
  ocupada.poner(false)
  impresion.poner({ available: false, active: false, enabled: false })
  assert.equal(valor(sw().props.sensitive), false)
  assert.ok(textos(v).includes(t.impresoras.estado.noInstalado))
  impresion.poner({ available: true, active: true, enabled: true })
  pulsar(boton(v, t.impresoras.configuracion.abrir))
  assert.deepEqual(anotado(), [["web"]])
  desmontar()
})
