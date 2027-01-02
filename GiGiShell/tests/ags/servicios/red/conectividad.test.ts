import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../energia/_falsos.ts"

class Emisor {
  senales = new Map<number, [string, (...args: any[]) => void]>()
  siguiente = 1
  connect(nombre: string, fn: (...args: any[]) => void) {
    this.senales.set(this.siguiente, [nombre, fn])
    return this.siguiente++
  }
  emitir(nombre: string) {
    for (const [senal, fn] of [...this.senales.values()]) if (senal === nombre) fn(this)
  }
}

const estadoWifi = createState({ conectada: false, ssid: "", intensidad: 0 })
const temporizadores = new Map<number, () => unknown>()
const retirados: number[] = []
let siguienteTemporizador = 1
let fallaAlFinalizar = false
const conectividad = { UNKNOWN: 0, NONE: 1, PORTAL: 2, LIMITED: 3, FULL: 4 }
const red = Object.assign(new Emisor(), {
  primary: 0,
  connectivity: conectividad.UNKNOWN,
  wired: Object.assign(new Emisor(), { state: 0 }),
  client: {
    comprobaciones: [] as Array<(_cliente: unknown, resultado: unknown) => void>,
    finales: 0,
    check_connectivity_async(_c: null, fn: (_cliente: unknown, resultado: unknown) => void) {
      this.comprobaciones.push(fn)
    },
    check_connectivity_finish() {
      if (fallaAlFinalizar) throw new Error("resultado vencido")
      this.finales++
    },
  },
})
const AstalNetwork = {
  Primary: { UNKNOWN: 0, WIRED: 1, WIFI: 2 },
  Connectivity: conectividad,
  DeviceState: { ACTIVATED: 100 },
  get_default: () => red,
}
const GLib = {
  PRIORITY_DEFAULT: 0,
  SOURCE_REMOVE: false,
  SOURCE_CONTINUE: true,
  timeout_add_seconds: (_prioridad: number, _segundos: number, fn: () => unknown) => {
    const id = siguienteTemporizador++
    temporizadores.set(id, fn)
    return id
  },
  source_remove: (id: number) => { retirados.push(id); temporizadores.delete(id) },
}

simular({
  "gi://AstalNetwork": { default: AstalNetwork },
  "gi://GLib": { default: GLib },
  "./estadoWifi": { observarEstadoWifi: () => estadoWifi[0] },
})

const { crearObservadorConexion } = await import("../../../../ags/servicios/red/conectividad.ts")

test("conectividad combina enlace y calidad, sondea portal sin solapar y para al quedar conectada", () => {
  const observador = crearObservadorConexion()
  const señales: Array<{ destino: unknown; nombres: string[]; fn: () => void }> = []
  const avisos: number[] = []
  const cicloVida = {
    conectarSenales(destino: unknown, nombres: string[], fn: () => void) {
      señales.push({ destino, nombres, fn })
      return () => {}
    },
    suscribir(estado: any, fn: () => void) {
      return estado.subscribe(fn)
    },
  } as any
  observador.suscribir(cicloVida, () => avisos.push(avisos.length + 1))
  assert.deepEqual(observador.leer(), { tipo: "none", calidad: "offline", ssid: "", intensidad: 0 })
  assert.equal(red.client.comprobaciones.length, 0, "sin enlace no consulta conectividad")

  estadoWifi[1]({ conectada: true, ssid: "Casa", intensidad: 67 })
  red.primary = AstalNetwork.Primary.WIFI
  assert.deepEqual(observador.leer(), { tipo: "wifi", calidad: "connected", ssid: "Casa", intensidad: 67 })
  assert.equal(red.client.comprobaciones.length, 1, "hace una comprobación inicial al conectar")

  red.connectivity = conectividad.PORTAL
  red.emitir("notify::connectivity")
  assert.equal(observador.leer().calidad, "portal")
  assert.equal(temporizadores.size, 1, "el portal arma un solo sondeo compartido")
  const [id, sondear] = [...temporizadores.entries()][0]
  sondear()
  sondear()
  assert.equal(red.client.comprobaciones.length, 2, "no solapa consultas si la anterior sigue en curso")

  red.connectivity = conectividad.LIMITED
  red.emitir("notify::connectivity")
  assert.equal(observador.leer().calidad, "limited")
  assert.equal(temporizadores.size, 1, "portal y conectividad limitada comparten el sondeo")
  red.connectivity = conectividad.FULL
  red.emitir("notify::connectivity")
  assert.equal(observador.leer().calidad, "connected")
  assert.equal(temporizadores.size, 0)
  assert.deepEqual(retirados, [id])

  red.client.comprobaciones[0](null, {})
  red.client.comprobaciones[1](null, {})
  assert.equal(red.client.finales, 2)

  red.connectivity = conectividad.NONE
  red.emitir("notify::connectivity")
  assert.equal(observador.leer().calidad, "limited", "NONE todavía representa una red limitada")
  red.connectivity = conectividad.LIMITED
  red.emitir("notify::connectivity")
  const [idReintento, reintentar] = [...temporizadores.entries()][0]
  reintentar()
  assert.equal(red.client.comprobaciones.length, 3)
  const avisosDeError: unknown[][] = []
  const advertirOriginal = console.warn
  console.warn = (...args: unknown[]) => avisosDeError.push(args)
  fallaAlFinalizar = true
  try {
    red.client.comprobaciones[2](null, {})
    assert.equal(avisosDeError.length, 1)
    assert.equal(avisosDeError[0][0], "No se pudo recomprobar la conectividad:")
    fallaAlFinalizar = false
    reintentar()
    assert.equal(red.client.comprobaciones.length, 4, "un resultado vencido no bloquea el próximo sondeo")
  } finally {
    fallaAlFinalizar = false
    console.warn = advertirOriginal
  }
  red.client.comprobaciones[3](null, {})
  red.connectivity = conectividad.FULL
  red.emitir("notify::connectivity")
  assert.deepEqual(retirados, [id, idReintento])

  estadoWifi[1]({ conectada: false, ssid: "", intensidad: 0 })
  assert.deepEqual(observador.leer(), { tipo: "none", calidad: "offline", ssid: "", intensidad: 0 })
  assert.ok(avisos.length >= 2)
  assert.ok(señales.some(({ nombres }) => nombres.includes("notify::wired")))
})
