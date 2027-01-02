import { test } from "node:test"
import assert from "node:assert/strict"
import { crearListaDispositivosBluetooth } from "../../../../ags/servicios/bluetooth/listaDispositivos.ts"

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

function crearAgenda() {
  let siguienteId = 0
  const tareas = new Map<number, () => boolean>()
  const canceladas: number[] = []
  return {
    tareas,
    canceladas,
    programar: (callback: () => boolean) => {
      const id = ++siguienteId
      tareas.set(id, callback)
      return id
    },
    cancelar: (id: number) => {
      canceladas.push(id)
      tareas.delete(id)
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
    agenda: crearAgenda(),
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
  const agenda = crearAgenda()
  const dispositivoActual = dispositivo()
  let vistas = true
  let lecturas = 0
  const publicadas: any[][] = []
  const lista = crearListaDispositivosBluetooth({
    bluetooth: { get_devices: () => { lecturas++; return [dispositivoActual] } },
    estaEnVista: () => vistas,
    puedeActualizar: () => true,
    publicar: (dispositivos) => publicadas.push(dispositivos),
    agenda,
  })

  lista.programar()
  lista.programar()
  assert.equal(agenda.tareas.size, 1, "varias señales comparten un solo idle")
  lista.actualizar()
  assert.equal(agenda.canceladas.length, 1)
  assert.equal(lecturas, 1)

  lista.programar()
  vistas = false
  const [idle] = agenda.tareas.values()
  idle()
  assert.equal(lecturas, 1, "un idle tardío no lee dispositivos con la vista cerrada")
  assert.equal(publicadas.length, 1)
})
