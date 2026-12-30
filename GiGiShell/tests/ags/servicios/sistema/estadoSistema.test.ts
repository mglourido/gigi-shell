// Lo que el servicio de estado hace con la radio al arrancar y en caliente: repone el Wi-Fi y el Bluetooth
// como los dejó el usuario (BlueZ lo enciende solo), y guarda en `system_state.json` únicamente lo que
// decidió él. Es el fallo silencioso clásico: el «apagado» se pierde en el siguiente arranque.
import assert from "node:assert/strict"
import test from "node:test"
import { GLib } from "../../_tsx.ts"
import { createState, ejecutados, execAsync, ficheros, simular, sistema } from "../../servicios/energia/_falsos.ts"
import { asentar, avanzar, ponerReloj } from "../../_reloj.ts"

const ESTADO = "/falso/config/gigishell/system_state.json"
ficheros.set(ESTADO, JSON.stringify({ wifi: false, bluetooth: false, volume: 0.4, mute: true }))

const senales = new Map<string, () => void>()
const adaptador = () => ({ get_property() {} })
const bt = {
  adapter: adaptador() as ReturnType<typeof adaptador> | null,
  isPowered: false,
  devices: [],
  connect: (s: string, fn: () => void) => { senales.set(s, fn) },
}
const wifi = { enabled: true, connect: () => 0 }
const senalesBus = new Map<string, (...args: any[]) => void>()
const alReanudar = () => senalesBus.get("PrepareForSleep")!(null, null, null, null, null, {
  deep_unpack: () => [false],
})
const alCambiarBlueZ = (...args: any[]) => senalesBus.get("PropertiesChanged")!(...args)
let estadoEnergia = "off"
const bus = {
  signal_subscribe: (...a: any[]) => { senalesBus.set(a[2], a.at(-1)) },
  call: (...a: any[]) => a.at(-1)(bus, {}),
  call_finish: () => ({ get_child_value: () => ({ get_variant: () => ({ get_string: () => [estadoEnergia] }) }) }),
}

function altavoz(volume: number, mute: boolean) {
  let siguienteId = 0
  const escuchas = new Map<number, () => void>()
  return {
    volume, mute, escuchas,
    connect(_senal: string, fn: () => void) {
      escuchas.set(++siguienteId, fn)
      return siguienteId
    },
    disconnect(id: number) { escuchas.delete(id) },
  }
}
const primero = altavoz(0.4, true)
const segundo = altavoz(0.6, false)
let alCambiarAltavoz: () => void
const audio = {
  defaultSpeaker: primero,
  connect: (_s: string, fn: () => void) => { alCambiarAltavoz = fn },
}

ponerReloj()
simular({
  "ags": { createState },
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "gi://GObject": { default: {
    Value: class { init() {} get_string() { return "/org/bluez/hci0" } },
  } },
  "gi://AstalBluetooth": { default: { get_default: () => bt } },
  "gi://AstalNetwork": { default: { get_default: () => ({ wifi }) } },
  "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
  "gi://Gio": { default: { bus_get_sync: () => bus, BusType: {}, DBusSignalFlags: {}, DBusCallFlags: {} } },
})
const { iniciarEstadoSistema } = await import("../../../../ags/servicios/sistema/estadoSistema.ts")
const { fijarEnergiaBluetooth } = await import("../../../../ags/servicios/bluetooth/restauracion.ts")
iniciarEstadoSistema()

const emitirBt = async (senal = "notify::is-powered") => { senales.get(senal)!(); await asentar() }
const guardado = () => JSON.parse(ficheros.get(ESTADO)!)
const ordenes = () => ejecutados.map((a) => a.join(" "))
const bluetoothctl = () => ordenes().filter((o) => /^(bluetoothctl|rfkill)/.test(o))

// `bluetoothctl power on/off` surte efecto en el adaptador, como en BlueZ.
sistema.responder = (a) => {
  if (a[0] === "bluetoothctl") bt.isPowered = a[2] === "on"
  return ""
}
/** BlueZ cambia el adaptador y lo anuncia. */
const blueZ = async (encendido: boolean) => { bt.isPowered = encendido; await emitirBt() }

test("al arrancar apaga el Wi-Fi que el usuario dejó apagado", async () => {
  await avanzar(0)
  assert.ok(ordenes().includes("nmcli radio wifi off"))
  assert.ok(!ordenes().includes("nmcli radio wifi on"))
})

test("el encendido que hace BlueZ solo se corrige, y el fichero sigue diciendo «apagado»", async () => {
  ejecutados.length = 0
  await avanzar(1000)
  assert.deepEqual(bluetoothctl(), [], "apagado como se guardó: no hay nada que hacer todavía")
  await blueZ(true)
  assert.deepEqual(bluetoothctl(), ["bluetoothctl power off"])
  await avanzar(3000)
  assert.equal(guardado().bluetooth, false)
})

test("asentado el adaptador, lo que encienda el usuario por fuera se adopta", async () => {
  await avanzar(6000)
  ejecutados.length = 0
  await blueZ(true)
  await avanzar(100)
  assert.deepEqual(bluetoothctl(), [])
  assert.equal(guardado().bluetooth, true)
})

test("un `Powered: false` con `PowerState` aún encendido (dongle reiniciándose) no es un apagado", async () => {
  estadoEnergia = "on"
  await blueZ(false)
  await avanzar(100)
  // La baja llega detrás: lo guardado vuelve a ser la intención, y al reaparecer se le enciende.
  bt.adapter = null
  await emitirBt("adapter-removed")
  await avanzar(100)
  assert.equal(guardado().bluetooth, true)
  bt.adapter = adaptador()
  ejecutados.length = 0
  await emitirBt("adapter-added")
  await avanzar(1000)
  assert.deepEqual(bluetoothctl(), ["rfkill unblock bluetooth", "bluetoothctl power on"])
  await avanzar(6000)
})

test("con el apagado confirmado sí se adopta, y al reaparecer se vuelve a apagar", async () => {
  estadoEnergia = "off"
  await blueZ(false)
  await avanzar(100)
  assert.equal(guardado().bluetooth, false)
  bt.adapter = null
  await emitirBt("adapter-removed")
  await avanzar(3000)
  assert.equal(guardado().bluetooth, false, "sin adaptador se conserva la decisión")
  bt.adapter = adaptador()
  bt.isPowered = true
  ejecutados.length = 0
  await emitirBt("adapter-added")
  assert.deepEqual(bluetoothctl(), ["bluetoothctl power off"])
  await avanzar(6000)
})

test("un bloqueo de rfkill y la vuelta de la suspensión reabren la ventana de restauración", async () => {
  for (const reabrir of [
    () => alCambiarBlueZ(null, null, null, null, null, {
      get_child_value: () => ({ lookup_value: () => ({ get_string: () => ["off-blocked"] }) }),
    }),
    () => alReanudar(),
  ]) {
    reabrir()
    ejecutados.length = 0
    await blueZ(true)
    assert.deepEqual(bluetoothctl(), ["bluetoothctl power off"])
    await avanzar(6000)
    assert.equal(guardado().bluetooth, false)
  }
})

test("el interruptor manda sobre lo guardado, incluso dentro de la ventana de restauración", async () => {
  alReanudar()
  ejecutados.length = 0
  void fijarEnergiaBluetooth(!bt.isPowered)
  await avanzar(1000)
  assert.deepEqual(bluetoothctl(), ["rfkill unblock bluetooth", "bluetoothctl power on"])
  await emitirBt()
  await avanzar(6000)
  assert.deepEqual(bluetoothctl(), ["rfkill unblock bluetooth", "bluetoothctl power on"])
  assert.equal(guardado().bluetooth, true)
})

test("si el adaptador no llega a encender, reintenta y avisa una sola vez", async () => {
  bt.isPowered = false
  const normal = sistema.responder
  sistema.responder = (a) => {
    if (a[0] === "rfkill") throw new Error("no hay rfkill")
    if (a[0] === "bluetoothctl") throw new Error("org.bluez.Error.Busy")
    return ""
  }
  ejecutados.length = 0
  let resultado: unknown
  void fijarEnergiaBluetooth(!bt.isPowered).then((r: unknown) => { resultado = r })
  await avanzar(20_000)
  sistema.responder = normal
  assert.equal(resultado, false)
  assert.equal(bluetoothctl().filter((o) => o === "bluetoothctl power on").length, 16)
  assert.deepEqual(ordenes().filter((o) => o.startsWith("notify-send")),
    ["notify-send -a Bluetooth Bluetooth No se pudo encender el adaptador"])
})

test("las señales del altavoz anterior se retiran al cambiar el predeterminado", async () => {
  assert.equal(primero.escuchas.size, 2)
  audio.defaultSpeaker = segundo
  alCambiarAltavoz!()
  await avanzar(2000)
  assert.equal(primero.escuchas.size, 0)
  assert.equal(segundo.escuchas.size, 2)
  assert.equal(guardado().volume, 0.6)
  assert.equal(guardado().mute, false)

  audio.defaultSpeaker = primero
  alCambiarAltavoz!()
  assert.equal(primero.escuchas.size, 2)
  assert.equal(segundo.escuchas.size, 0)
})
