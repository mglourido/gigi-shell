export type AgendaBluetooth = {
  programar: (callback: () => boolean) => number
  cancelar: (id: number) => void
}

/** Observa altas y cambios de los dispositivos solo mientras la vista los usa. */
export function crearListaDispositivosBluetooth({
  bluetooth,
  estaEnVista,
  puedeActualizar,
  publicar,
  agenda,
}: {
  bluetooth: { get_devices: () => any[] }
  estaEnVista: () => boolean
  puedeActualizar: () => boolean
  publicar: (dispositivos: any[]) => void
  agenda: AgendaBluetooth
}) {
  const señales = new Map<any, number[]>()
  const propiedades = [
    "notify::alias", "notify::name", "notify::icon",
    "notify::connected", "notify::paired",
  ]
  let pendiente: number | null = null

  const desconectarDispositivos = (lista: any[]) => {
    const vivos = new Set(lista)
    for (const [dispositivo, ids] of señales) {
      if (vivos.has(dispositivo)) continue
      for (const id of ids) {
        try { dispositivo.disconnect(id) } catch {}
      }
      señales.delete(dispositivo)
    }
    for (const dispositivo of lista) {
      if (señales.has(dispositivo)) continue
      const ids: number[] = []
      for (const señal of propiedades) {
        try { ids.push(dispositivo.connect(señal, programar)) } catch {}
      }
      señales.set(dispositivo, ids)
    }
  }

  const actualizar = () => {
    // Una lectura inmediata absorbe el idle que esperaba para publicar lo mismo.
    if (pendiente !== null) {
      agenda.cancelar(pendiente)
      pendiente = null
    }
    if (!puedeActualizar()) return
    const dispositivos = bluetooth.get_devices()
    desconectarDispositivos(dispositivos)
    publicar(dispositivos)
  }

  const programar = () => {
    if (!estaEnVista() || pendiente !== null) return
    pendiente = agenda.programar(() => {
      pendiente = null
      if (estaEnVista()) actualizar()
      return false
    })
  }

  const desconectarTodos = () => desconectarDispositivos([])
  const liberar = () => {
    if (pendiente !== null) agenda.cancelar(pendiente)
    pendiente = null
    desconectarTodos()
  }

  return { actualizar, programar, desconectarTodos, liberar }
}
