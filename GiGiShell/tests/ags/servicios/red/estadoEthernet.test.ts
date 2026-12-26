// Todas las interfaces cableadas físicas (no solo la de AstalNetwork), ordenadas, sin veth.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../energia/_falsos.ts"

class Emisor {
  senales = new Map<number, [string, () => void]>()
  siguiente = 1
  connect(n: string, f: () => void) { this.senales.set(this.siguiente, [n, f]); return this.siguiente++ }
  disconnect(id: number) { this.senales.delete(id) }
  emitir(n: string) { for (const [s, f] of [...this.senales.values()]) if (s === n) f() }
}
const ETHERNET = 1, VETH = 20, ACTIVADO = 100
class Cableada extends Emisor {
  iface = ""; estado = ACTIVADO; velocidad = 0; perfil: string | null = null
  tipo = ETHERNET; real = true
  get_device_type() { return this.tipo }
  get_state() { return this.estado }
  get_iface() { return this.iface }
  get_speed() { return this.velocidad }
  get_active_connection() { return this.perfil === null ? null : { get_id: () => this.perfil } }
}
const nueva = (d: Partial<Cableada>) => Object.assign(new Cableada(), d)
const b = nueva({ iface: "enp9s0", velocidad: 2500, perfil: "Oficina" })
const a = nueva({ iface: "enp1s0", velocidad: 100 })
let aparatos = [b, a, nueva({ iface: "veth0", tipo: VETH }), nueva({ iface: "fantasma", real: false })]
const cliente = Object.assign(new Emisor(), { networking_enabled: true, get_devices: () => aparatos })
simular({
  ags: { createState },
  "gi://AstalNetwork": { default: { get_default: () => ({ client: cliente }) } },
  "gi://NM": { default: {
    DeviceState: { ACTIVATED: ACTIVADO }, DeviceType: { ETHERNET }, DeviceEthernet: Cableada,
  } },
})
const m = await import("../../../../ags/servicios/red/estadoEthernet.ts")

test("cuenta los puertos físicos y lista las conexiones ordenadas por interfaz", () => {
  const estado = m.observarEstadoEthernet()
  assert.deepEqual(estado.get(), { redHabilitada: true, dispositivos: 2, conectadas: [
    { interfaz: "enp1s0", nombre: "enp1s0", velocidad: 100 },
    { interfaz: "enp9s0", nombre: "Oficina", velocidad: 2500 },
  ] })
  let avisos = 0
  estado.subscribe(() => avisos++)
  a.emitir("state-changed")
  assert.equal(avisos, 0)
  a.estado = 30; a.emitir("state-changed")
  assert.equal(estado.get().conectadas.length, 1)
  cliente.networking_enabled = false; cliente.emitir("notify::networking-enabled")
  assert.equal(estado.get().redHabilitada, false)
})

test("quitar un puerto suelta sus señales", () => {
  aparatos = [a]
  cliente.emitir("device-removed")
  assert.equal(b.senales.size, 0)
  assert.equal(m.observarEstadoEthernet().get().dispositivos, 1)
  aparatos = [a, b]
  m.refrescarEstadoEthernet()
  assert.equal(b.senales.size, 2)
  assert.equal(a.senales.size, 2)
})

test("velocidad legible", () => {
  assert.deepEqual([0, -1, 100, 1000, 2500].map(m.formatearVelocidadEnlace),
    ["", "", "100 Mb/s", "1 Gb/s", "2.5 Gb/s"])
})
