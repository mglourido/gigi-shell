import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular, turno } from "../energia/_falsos.ts"

const llamadas: string[][] = []
const temporizadores = new Map<number, { ms: number; fn: () => unknown }>()
const llamadasBus: unknown[][] = []
let siguienteTimer = 1
let adaptador: object | null = {}
let encendido = false
let ejecutar: (argv: string[]) => Promise<string> = async () => ""
let falloBus: Error | null = null
let falloLectura: Error | null = null
let powerState = "off"
let callbackSenal: ((...args: any[]) => void) | null = null

const conexion = {
  signal_subscribe: (...args: unknown[]) => {
    callbackSenal = args[6] as (...args: any[]) => void
    return 1
  },
  call: (...args: unknown[]) => {
    llamadasBus.push(args)
    const callback = args[9] as (conexion: unknown, resultado: unknown) => void
    queueMicrotask(() => callback(conexion, {}))
  },
  call_finish: () => {
    if (falloLectura) throw falloLectura
    return { get_child_value: () => ({ get_variant: () => ({ get_string: () => [powerState] }) }) }
  },
}
const AstalBluetooth = { get_default: () => ({ adapter: adaptador, isPowered: encendido }) }
const GLib = {
  PRIORITY_DEFAULT: 0,
  Variant: class {
    tipo: string
    valor: unknown
    constructor(tipo: string, valor: unknown) { this.tipo = tipo; this.valor = valor }
  },
  VariantType: { new: (tipo: string) => tipo },
  timeout_add: (_prioridad: number, ms: number, fn: () => unknown) => {
    const id = siguienteTimer++
    temporizadores.set(id, { ms, fn })
    return id
  },
  SOURCE_REMOVE: false,
}
const Gio = {
  BusType: { SYSTEM: 1 },
  DBusCallFlags: { NONE: 0 },
  DBusSignalFlags: { NONE: 0 },
  bus_get_sync: () => {
    if (falloBus) throw falloBus
    return conexion
  },
}

simular({
  "ags/process": { execAsync: (argv: string[]) => { llamadas.push(argv); return ejecutar(argv) } },
  "gi://AstalBluetooth": { default: AstalBluetooth },
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  "./descubrimiento": { rutaAdaptador: () => "/org/bluez/hci0" },
})

const { leerEstadoEnergiaAdaptador, setBluetoothPower, vigilarBloqueoRadioBluetooth } =
  await import("../../../../ags/servicios/bluetooth/energiaAdaptador.ts")

const dispararTimer = (esperado: number) => {
  const [id, timer] = [...temporizadores.entries()][0]
  assert.equal(timer.ms, esperado)
  temporizadores.delete(id)
  timer.fn()
}

beforeEach(() => {
  llamadas.length = 0
  temporizadores.clear()
  llamadasBus.length = 0
  adaptador = {}
  encendido = false
  ejecutar = async () => ""
  falloBus = null
  falloLectura = null
  powerState = "off"
  callbackSenal = null
})

test("encender espera a que el dongle se asiente, tolera rfkill y reintenta BlueZ", async () => {
  const advertencias: unknown[][] = []
  const advertirOriginal = console.warn
  console.warn = (...args: unknown[]) => advertencias.push(args)
  let intentos = 0
  ejecutar = async (argv) => {
    if (argv[0] === "rfkill") throw new Error("sin radios")
    if (argv[0] === "bluetoothctl") {
      intentos++
      if (intentos === 1) throw new Error("org.bluez.Error.InProgress")
      encendido = true
    }
    return ""
  }
  try {
    const resultado = setBluetoothPower(true, false)
    await turno()
    assert.deepEqual(llamadas[0], ["rfkill", "unblock", "bluetooth"])
    assert.equal(advertencias.length, 1, "rfkill fallido no aborta el encendido")
    const ocupado = await setBluetoothPower(false, false)
    assert.equal(ocupado, false, "no solapa cambios de energía")

    dispararTimer(250)
    await turno()
    assert.equal(intentos, 1)
    dispararTimer(350)
    assert.equal(await resultado, true)
    assert.equal(intentos, 2)
    assert.deepEqual(llamadas.slice(1), [
      ["bluetoothctl", "power", "on"],
      ["bluetoothctl", "power", "on"],
    ])
  } finally {
    console.warn = advertirOriginal
  }
})

test("un adaptador ausente no ejecuta comandos y un apagado fallido se informa", async () => {
  adaptador = null
  assert.equal(await setBluetoothPower(false), false)
  assert.deepEqual(llamadas, [])

  adaptador = {}
  const errores: unknown[][] = []
  const errorOriginal = console.error
  console.error = (...args: unknown[]) => errores.push(args)
  ejecutar = async () => { throw new Error("BlueZ ocupado") }
  try {
    assert.equal(await setBluetoothPower(false, false), false)
    assert.deepEqual(llamadas, [["bluetoothctl", "power", "off"]])
    assert.equal(errores[0][0], "No se pudo apagar Bluetooth: BlueZ ocupado")
  } finally {
    console.error = errorOriginal
  }
})

test("la lectura D-Bus separa estado, propiedad no soportada y objeto desaparecido", async () => {
  assert.equal(await leerEstadoEnergiaAdaptador({}), "off")
  assert.equal(llamadasBus.length, 1)
  assert.equal(llamadasBus[0][1], "/org/bluez/hci0")
  assert.equal(llamadasBus[0][3], "Get")

  falloLectura = new Error("GDBus.Error:org.freedesktop.DBus.Error.UnknownProperty")
  assert.equal(await leerEstadoEnergiaAdaptador({}), null)
  falloLectura = new Error("org.freedesktop.DBus.Error.NoReply")
  assert.equal(await leerEstadoEnergiaAdaptador({}), undefined)
  falloBus = new Error("bus cerrado")
  assert.equal(await leerEstadoEnergiaAdaptador({}), undefined)
})

test("la señal de rfkill solo avisa al bloquearse la radio", () => {
  let avisos = 0
  vigilarBloqueoRadioBluetooth(() => avisos++)
  assert.ok(callbackSenal)
  const estado = (valor: string) => ({
    get_child_value: (i: number) => i === 1 ? {
      lookup_value: () => ({ get_string: () => [valor] }),
    } : null,
  })
  callbackSenal!(null, null, null, null, null, estado("on"))
  callbackSenal!(null, null, null, null, null, estado("off"))
  callbackSenal!(null, null, null, null, null, estado("off-blocked"))
  assert.equal(avisos, 1)
})
