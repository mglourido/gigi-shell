import { test } from "node:test"
import assert from "node:assert/strict"
import { emisor } from "../../modulos/_dobles.ts"
import { simular, turno } from "../energia/_falsos.ts"

const temporizadores = new Map<number, { ms: number; fn: () => unknown }>()
const inactivos = new Map<number, () => unknown>()
let siguiente = 1
const bluetooth = emisor({ adapter: {} as object | null, isPowered: false })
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

// El módulo guarda su estado: los tests siguen una misma sesión, en orden.
let cambios = 0
const asentar = async () => {
  const [[id, { ms, fn }]] = [...temporizadores]
  assert.equal(ms, 5000)
  temporizadores.delete(id)
  fn()
  await turno()
}
/** La intención guardada: con adaptador y restauración cerrada, la lectura da el estado real. */
const intencionGuardada = () => {
  const { adapter } = bluetooth
  bluetooth.adapter = null
  try { return leerIntencionBluetooth() } finally { bluetooth.adapter = adapter }
}

test("al iniciar, un encendido tardío de BlueZ se corrige y no se adopta como preferencia", async () => {
  vigilarEstadoBluetooth(false, () => cambios++)
  for (const fn of inactivos.values()) fn()
  inactivos.clear()
  assert.equal(temporizadores.size, 1)
  assert.deepEqual(cambiosEnergia, [], "coincidir no basta para actuar ni para cerrar")

  bluetooth.isPowered = true
  assert.equal(leerIntencionBluetooth(), false)
  bluetooth.avisar("notify::is-powered")
  await turno()
  assert.deepEqual(cambiosEnergia, [false])
  await asentar()
  assert.equal(intencionGuardada(), false)
})

test("un adaptador reenumerado vuelve a recibir la intención", async () => {
  cambiosEnergia.length = 0
  bluetooth.adapter = null
  bluetooth.avisar("adapter-removed")
  bluetooth.adapter = {}
  bluetooth.isPowered = true
  bluetooth.avisar("adapter-added")
  await turno()
  assert.deepEqual(cambiosEnergia, [false])
  assert.equal(temporizadores.size, 1, "cada generación abre otra ventana de asentamiento")
  await asentar()
  assert.equal(intencionGuardada(), false)
})

test("asentado, adopta lo que haga el usuario y descarta lecturas de energía viejas o sin confirmar", async () => {
  const lecturas: ((estado: string) => void)[] = []
  leerEnergia = () => new Promise((resolver) => { lecturas.push(resolver) })
  const energia = (encendido: boolean) => { bluetooth.isPowered = encendido; bluetooth.avisar("notify::is-powered") }

  energia(true)
  assert.equal(intencionGuardada(), true)
  energia(false)
  energia(true)
  energia(false)
  lecturas[0]("off")
  await turno()
  assert.equal(intencionGuardada(), true, "una lectura vieja no vale para el apagado actual")
  lecturas[1]("off-enabling")
  await turno()
  assert.equal(intencionGuardada(), true, "un reinicio del adaptador no es un apagado del usuario")

  energia(false)
  const antes = cambios
  lecturas[2]("off")
  await turno()
  assert.equal(intencionGuardada(), false)
  assert.equal(cambios, antes + 1, "el apagado confirmado se guarda")
})
