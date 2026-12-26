// El mosaico de Bluetooth del panel principal enseña SIEMPRE el estado real del adaptador: cada
// señal de AstalBluetooth lo vuelve a leer, y abrir el panel lo reconcilia si alguna se perdió.
// Que AstalBluetooth emita esas señales de verdad lo comprueba tests/contratos/bluetooth-astal.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, prop, universal } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"

const senales = new Map<string, (() => void)[]>()
const emitir = (s: string) => { for (const fn of senales.get(s) ?? []) fn() }
const bt: any = {
  adapter: {} as object | null,
  isPowered: true,
  get_devices: () => [],
  connect: (s: string, fn: () => void) => { senales.set(s, [...(senales.get(s) ?? []), fn]) },
}

let shell: any
let mosaico: any
if (!sinAgs) {
  shell = await cargarTsx("ags/estado/shell.tsx")
  const modulo = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", {
    exportar: ["QsTiles"],
    dobles: {
      "ags/estado/shell": shell,
      "ags/servicios/bluetooth/descubrimiento": { escaneandoBt: createState(false)[0], volcandoCacheBt: createState(false)[0], rutaAdaptador: () => "/org/bluez/hci0" },
      "gi://AstalBluetooth": { default: { get_default: () => bt } },
      "gi://AstalNetwork": { default: { get_default: () => universal("red"), Primary: {}, DeviceState: {} } },
      "gi://AstalWp": { default: { get_default: () => null } },
    },
  })
  const nada = () => {}
  const panel = modulo.QsTiles({
    onWifiClick: nada, onBluetoothClick: nada, onDisplayClick: nada,
    onAudioClick: nada, onMicClick: nada, onCamaraClick: nada,
  })
  mosaico = arbol(panel).find((n) => n.tipo === "QsTile" && n.props.label === "Bluetooth")
}

const ve = () => [prop(mosaico, "active"), prop(mosaico, "subtitle")]
const real = (adaptador: boolean, encendido: boolean) => {
  bt.adapter = adaptador ? {} : null
  bt.isPowered = encendido
}

test("cada señal del adaptador vuelve a leer el estado real", { skip: sinAgs }, () => {
  for (const senal of ["notify::is-powered", "notify::is-connected", "notify::devices",
    "notify::adapter", "adapter-added", "adapter-removed"]) {
    real(true, true); emitir(senal)
    assert.deepEqual(ve(), [true, "Desconectado"], senal)
    real(true, false); emitir(senal)
    assert.deepEqual(ve(), [false, "Desactivado"], senal)
  }
  real(false, false); emitir("adapter-removed")
  assert.deepEqual(ve(), [false, "Incompatible"])
})

test("abrir el panel reconcilia una señal perdida", { skip: sinAgs }, () => {
  real(true, true); emitir("notify::is-powered")
  real(true, false)
  shell.setQuickSettingsVisible(false)
  shell.setQuickSettingsVisible(true)
  assert.deepEqual(ve(), [false, "Desactivado"])
})
