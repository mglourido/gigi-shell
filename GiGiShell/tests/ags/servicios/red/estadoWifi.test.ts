// Estado Wi-Fi leído de libnm: sigue al dispositivo y al punto de acceso aunque cambien, sin dejar
// señales colgadas en los anteriores.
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
const punto = (ssid: string, fuerza: number) => Object.assign(new Emisor(), {
  ssid, fuerza,
  get_ssid() { return { get_data: () => new TextEncoder().encode(this.ssid) } },
  get_strength() { return this.fuerza },
})
const ACTIVADO = 100
const aparato = Object.assign(new Emisor(), {
  estado: ACTIVADO, ap: punto("Casa inventada", 70),
  get_state() { return this.estado }, get_active_access_point() { return this.ap },
})
const cliente = Object.assign(new Emisor(), { wireless_enabled: true })
const red = Object.assign(new Emisor(), { client: cliente, wifi: { device: aparato } as any })
simular({
  ags: { createState },
  "gi://AstalNetwork": { default: { get_default: () => red } },
  "gi://NM": { default: {
    DeviceState: { ACTIVATED: ACTIVADO },
    utils_ssid_to_utf8: (b: Uint8Array) => new TextDecoder().decode(b),
  } },
})
const m = await import("../../../../ags/servicios/red/estadoWifi.ts")

test("sigue la conexión, la señal y el cambio de punto de acceso", () => {
  const estado = m.observarEstadoWifi()
  assert.deepEqual(estado.get(), { habilitada: true, conectada: true, ssid: "Casa inventada", intensidad: 70 })
  m.observarEstadoWifi()
  assert.equal(red.senales.size, 1, "se suscribe una vez")
  let avisos = 0
  estado.subscribe(() => avisos++)
  aparato.ap.fuerza = 40; aparato.ap.emitir("notify::strength")
  aparato.ap.emitir("notify::strength")
  assert.deepEqual([estado.get().intensidad, avisos], [40, 1], "sin cambios no se republica")
  const viejo = aparato.ap
  aparato.ap = punto("Otra", 55); aparato.emitir("notify::active-access-point")
  assert.equal(viejo.senales.size, 0)
  assert.equal(estado.get().ssid, "Otra")
  aparato.estado = 30; aparato.emitir("state-changed")
  assert.deepEqual(estado.get(), { habilitada: true, conectada: false, ssid: "", intensidad: 0 })
  cliente.wireless_enabled = false; cliente.emitir("notify::wireless-enabled")
  assert.equal(estado.get().habilitada, false)
})

test("al desaparecer el adaptador suelta sus señales y queda desconectado", () => {
  const ap = aparato.ap
  red.wifi = null
  red.emitir("notify::wifi")
  assert.deepEqual([aparato.senales.size, ap.senales.size], [0, 0])
  assert.equal(m.observarEstadoWifi().get().conectada, false)
  red.wifi = { device: aparato }; aparato.estado = ACTIVADO
  m.refrescarEstadoWifi()
  assert.equal(m.observarEstadoWifi().get().conectada, true)
  assert.equal(aparato.senales.size, 3)
})
