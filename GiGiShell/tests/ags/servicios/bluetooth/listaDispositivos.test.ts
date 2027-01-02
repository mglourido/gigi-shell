import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

// Los idles de GLib, a mano: `tareas` son los pendientes y `canceladas` los `source_remove`.
const tareas = new Map<number, () => boolean>()
const canceladas: number[] = []
let siguienteTarea = 0
simular({ "gi://GLib": { default: {
  PRIORITY_DEFAULT_IDLE: 200, SOURCE_REMOVE: false,
  idle_add: (_prioridad: number, tarea: () => boolean) => { tareas.set(++siguienteTarea, tarea); return siguienteTarea },
  source_remove: (id: number) => { canceladas.push(id); return tareas.delete(id) },
} } })
const { crearListaDispositivosBluetooth } = await import("../../../../ags/servicios/bluetooth/listaDispositivos.ts")

/** Vence el idle pendiente: GLib lo retira al devolver `SOURCE_REMOVE`. */
function correrIdle() {
  const [[id, tarea]] = tareas
  tareas.delete(id)
  assert.equal(tarea(), false)
}

function dispositivo() {
  let siguienteId = 0
  const callbacks = new Map<number, () => void>()
  const desconectadas: number[] = []
  return {
    callbacks,
    desconectadas,
    connect: (_senal: string, callback: () => void) => {
      const id = ++siguienteId
      callbacks.set(id, callback)
      return id
    },
    disconnect: (id: number) => {
      desconectadas.push(id)
      callbacks.delete(id)
    },
  }
}

test("suscribe propiedades y desconecta dispositivos retirados o al liberar", () => {
  const primero = dispositivo()
  const segundo = dispositivo()
  let actuales = [primero]
  const publicadas: any[][] = []
  const lista = crearListaDispositivosBluetooth({
    bluetooth: { get_devices: () => actuales },
    estaEnVista: () => true,
    puedeActualizar: () => true,
    publicar: (dispositivos) => publicadas.push(dispositivos),
  })

  lista.actualizar()
  assert.equal(primero.callbacks.size, 5)
  actuales = [primero, segundo]
  lista.actualizar()
  assert.equal(primero.callbacks.size, 5, "no duplica las señales de dispositivos ya observados")
  assert.equal(segundo.callbacks.size, 5)
  actuales = [segundo]
  lista.actualizar()
  assert.equal(primero.callbacks.size, 0, "suelta el objeto que ya no aparece en BlueZ")
  assert.equal(primero.desconectadas.length, 5)

  lista.liberar()
  assert.equal(segundo.callbacks.size, 0, "liberar suelta las señales restantes")
  assert.equal(publicadas.length, 3)
})

test("agrupa señales en un idle y una lectura inmediata cancela el pendiente", () => {
  tareas.clear()
  canceladas.length = 0
  const aparato = dispositivo()
  let vistas = true
  let lecturas = 0
  const publicadas: any[][] = []
  const lista = crearListaDispositivosBluetooth({
    bluetooth: { get_devices: () => { lecturas++; return [aparato] } },
    estaEnVista: () => vistas,
    puedeActualizar: () => true,
    publicar: (dispositivos) => publicadas.push(dispositivos),
  })

  lista.programar()
  lista.programar()
  assert.equal(tareas.size, 1, "varias señales comparten un solo idle")
  lista.actualizar()
  assert.equal(canceladas.length, 1)
  assert.equal(lecturas, 1)

  // Una señal del propio aparato pide la lectura, y el idle ya vencido no se vuelve a cancelar.
  for (const avisar of aparato.callbacks.values()) avisar()
  assert.equal(tareas.size, 1)
  correrIdle()
  assert.equal(lecturas, 2)
  lista.actualizar()
  assert.equal(canceladas.length, 1)

  lista.programar()
  vistas = false
  correrIdle()
  assert.equal(lecturas, 3, "un idle tardío no lee dispositivos con la vista cerrada")
  assert.equal(publicadas.length, 3)
  lista.liberar()
})
