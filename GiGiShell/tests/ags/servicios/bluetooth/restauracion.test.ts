import { test } from "node:test"
import assert from "node:assert/strict"
import { simular, turno } from "../energia/_falsos.ts"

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

const temporizadores = new Map<number, { ms: number; fn: () => unknown }>()
const inactivos = new Map<number, () => unknown>()
let siguiente = 1
const adaptadorInicial = {}
const bluetooth = Object.assign(new Emisor(), { adapter: adaptadorInicial as object | null, isPowered: false })
const cambiosEnergia: boolean[] = []
let leerEnergia: () => Promise<string | null | undefined> = async () => bluetooth.isPowered ? "on" : "off"
const GLib = {
  PRIORITY_DEFAULT: 0,
  PRIORITY_DEFAULT_IDLE: 1,
  SOURCE_REMOVE: false,
  timeout_add: (_prioridad: number, ms: number, fn: () => unknown) => {
    const id = siguiente++
    temporizadores.set(id, { ms, fn })
    return id
  },
  idle_add: (_prioridad: number, fn: () => unknown) => {
    const id = siguiente++
    inactivos.set(id, fn)
    return id
  },
  source_remove: (id: number) => { temporizadores.delete(id); inactivos.delete(id) },
}

simular({
  "gi://AstalBluetooth": { default: { get_default: () => bluetooth } },
  "gi://GLib": { default: GLib },
  "../sistema/reanudacion": { alReanudar: () => {} },
  "./energiaAdaptador": {
    leerEstadoEnergiaAdaptador: () => leerEnergia(),
    setBluetoothPower: async (encendido: boolean) => {
      cambiosEnergia.push(encendido)
      bluetooth.isPowered = encendido
      return true
    },
    vigilarBloqueoRadioBluetooth: () => {},
  },
})

const { leerIntencionBluetooth, vigilarEstadoBluetooth } =
  await import("../../../../ags/servicios/bluetooth/restauracion.ts")

test("la intención se mantiene al asentarse BlueZ y vuelve a aplicarse tras reenumerar el adaptador", async () => {
  const cambios: number[] = []
  vigilarEstadoBluetooth(false, () => cambios.push(cambios.length + 1))
  const inicial = [...inactivos.values()][0]
  inactivos.clear()
  inicial()

  assert.equal(temporizadores.size, 1)
  assert.equal([...temporizadores.values()][0].ms, 5000)
  assert.equal(cambiosEnergia.length, 0, "espera el asentamiento aunque ya coincida el estado")
  assert.equal(leerIntencionBluetooth(), false, "no adopta un encendido tardío como preferencia")

  const temporizadorInicial = [...temporizadores.entries()][0]
  temporizadores.delete(temporizadorInicial[0])
  temporizadorInicial[1].fn()
  await turno()
  assert.equal(leerIntencionBluetooth(), false)

  bluetooth.adapter = null
  bluetooth.emitir("adapter-removed")
  bluetooth.adapter = {}
  bluetooth.isPowered = true
  bluetooth.emitir("adapter-added")
  await turno()

  assert.deepEqual(cambiosEnergia, [false], "vuelve a apagar el adaptador nuevo que BlueZ encendió")
  assert.equal(leerIntencionBluetooth(), false)
  assert.equal(temporizadores.size, 1, "cada generación nueva abre otra ventana de asentamiento")

  const temporizadorNuevo = [...temporizadores.entries()][0]
  temporizadores.delete(temporizadorNuevo[0])
  temporizadorNuevo[1].fn()
  await turno()
  assert.equal(leerIntencionBluetooth(), false)
  assert.ok(cambios.length >= 2)

  let entregarLectura!: (estado: string) => void
  leerEnergia = () => new Promise((resolver) => { entregarLectura = resolver })
  bluetooth.isPowered = false
  bluetooth.emitir("notify::is-powered")
  bluetooth.isPowered = true
  bluetooth.emitir("notify::is-powered")
  entregarLectura("off")
  await turno()
  assert.equal(leerIntencionBluetooth(), true, "una lectura vieja no pisa un cambio de energía más reciente")
})
