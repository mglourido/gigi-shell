// El indicador de red (cable, Wi-Fi o nada, con sus estados) y el portal cautivo: mientras
// NetworkManager diga PORTAL o LIMITED se le pide recomprobar; con conectividad total, el sondeo se
// retira.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, dependencias } from "../../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../../_tsx.ts"
import { relojes, vencer } from "../../../../servicios/energia/_falsos.ts"
import { desmontar, emisor } from "../../../_dobles.ts"

const C = { UNKNOWN: 0, NONE: 1, PORTAL: 2, LIMITED: 3, FULL: 4 }
const esperas: number[] = []
const real = GLib.timeout_add_seconds
GLib.timeout_add_seconds = (p: number, s: number, fn: () => unknown) => (esperas.push(s), real(p, s, fn))

const Primary = { UNKNOWN: 0, WIRED: 1, WIFI: 2 }
const DeviceState = { DISCONNECTED: 30, ACTIVATED: 100 }
const pendientes: ((c: unknown, r: unknown) => void)[] = []
let fallar = false
const redFalsa = emisor({
  primary: Primary.UNKNOWN, connectivity: C.FULL, wired: null as any,
  client: {
    check_connectivity_async: (_c: unknown, fn: (c: unknown, r: unknown) => void) => {
      if (fallar) throw new Error("NM no responde")
      pendientes.push(fn)
    },
    check_connectivity_finish: () => { throw new Error("cancelada") },
  },
})
const [wifi, ponerWifi] = createState({ conectada: false, ssid: "", intensidad: 0 })

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/conectividad/Red.tsx", {
  dobles: {
    "gi://AstalNetwork": {
      default: { Connectivity: C, Primary, DeviceState, get_default: () => redFalsa },
    },
    "ags/servicios/red/estadoWifi": { observarEstadoWifi: () => wifi, refrescarEstadoWifi() {} },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  },
})

const [visible, ponerVisible] = createState(true)
const [refrescar, ponerRefrescar] = createState(true)
const montar = () => m.default({ visibilidad: { visible, refrescar } })
const conectividad = (valor: number) => {
  redFalsa.connectivity = valor
  redFalsa.avisar("notify::connectivity")
}

test("dos barras comparten un sondeo cada diez segundos y una recomprobación cada vez", { skip: sinAgs }, () => {
  const avisar = console.warn
  console.warn = () => {}
  try {
    montar()
    montar()
    assert.equal(relojes.size, 0)
    conectividad(C.PORTAL)
    conectividad(C.LIMITED)
    assert.deepEqual([relojes.size, esperas], [1, [10]])
    vencer(); vencer()
    assert.equal(pendientes.length, 1, "con una en curso no se apila otra")
    pendientes[0](null, {})
    vencer()
    assert.equal(pendientes.length, 2, "aunque termine en error, la siguiente sale")
    pendientes[1](null, {})
    fallar = true; vencer(); fallar = false
    vencer()
    assert.equal(pendientes.length, 3, "y si ni arranca, tampoco se queda atascada")
    conectividad(C.FULL)
    pendientes[2](null, {})
    assert.equal(relojes.size, 0)
    conectividad(C.PORTAL)
    redFalsa.connectivity = C.FULL
    vencer()
    assert.equal(relojes.size, 0, "sin señal, el propio tic lo nota y se retira")
    conectividad(C.LIMITED)
    assert.equal(relojes.size, 1)
  } finally {
    console.warn = avisar
    conectividad(C.FULL)
    pendientes.length = 0
    desmontar()
  }
})

test("con enlace activo y conectividad desconocida, se comprueba una sola vez por sesión", { skip: sinAgs }, () => {
  conectividad(C.UNKNOWN)
  try {
    montar()
    montar()
    assert.equal(pendientes.length, 0)
    ponerWifi({ conectada: true, ssid: "a", intensidad: 70 })
    assert.equal(pendientes.length, 1)
    desmontar()
    montar()
    assert.equal(pendientes.length, 1)
  } finally {
    conectividad(C.FULL)
    ponerWifi({ conectada: false, ssid: "", intensidad: 0 })
    pendientes.length = 0
    desmontar()
  }
})

test("sin cable ni Wi-Fi se esconde; el cable enchufado en caliente aparece", { skip: sinAgs }, () => {
  redFalsa.wired = null
  const w = montar()
  assert.equal(w.props.visible(), false, "un equipo sin red no enseña un icono vacío")
  const cable = emisor({ state: DeviceState.ACTIVATED })
  redFalsa.wired = cable
  redFalsa.avisar("notify::wired")
  assert.equal(w.props.visible(), true)
  assert.deepEqual(w.props.cssClasses(), ["network", "wired"])
  assert.equal(w.titulo(), "Ethernet")
  cable.state = DeviceState.DISCONNECTED
  cable.avisar("notify::state")
  assert.equal(w.props.visible(), false)
  desmontar()
  assert.deepEqual([redFalsa.escuchas(), cable.escuchas()], [1, 0], "solo queda la vigilancia de la sesión")
})

test("Wi-Fi sin Internet o con portal lo dice; sin nombre de red no queda en blanco", { skip: sinAgs }, () => {
  redFalsa.wired = null
  redFalsa.primary = Primary.WIFI
  ponerWifi({ conectada: true, ssid: "", intensidad: 70 })
  const w = montar()
  assert.equal(w.titulo(), "Wi-Fi")
  redFalsa.connectivity = C.PORTAL
  redFalsa.avisar("notify::connectivity")
  assert.deepEqual(w.props.cssClasses(), ["network", "portal"])
  assert.match(w.titulo(), /portal cautivo/)
  redFalsa.connectivity = C.NONE
  redFalsa.avisar("notify::connectivity")
  assert.match(w.titulo(), /Sin internet/)
  redFalsa.connectivity = C.FULL
  redFalsa.primary = Primary.UNKNOWN
  ponerWifi({ conectada: false, ssid: "", intensidad: 0 })
  desmontar()
})

test("lo que cambia mientras la barra baja no se pierde, y oculta no repinta", { skip: sinAgs }, () => {
  redFalsa.wired = null
  const w = montar()
  ponerVisible(false)
  ponerRefrescar(false)
  ponerWifi({ conectada: true, ssid: "a", intensidad: 90 })
  assert.equal(w.props.visible(), false, "oculta no repinta")
  ponerRefrescar(true)
  ponerWifi({ conectada: true, ssid: "b", intensidad: 90 })
  ponerVisible(true)
  assert.equal(w.titulo(), "b")
  ponerWifi({ conectada: false, ssid: "", intensidad: 0 })
  desmontar()
})

test("construirlo no lo ata a su propio estado: la ranura lo reharía en cada refresco", { skip: sinAgs }, () => {
  assert.equal(dependencias(montar).size, 0)
  desmontar()
})
