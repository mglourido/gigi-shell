// Lista viva de aparatos del menú Bluetooth.
//
// `notify::devices` y `device-added`/`device-removed` solo hablan de ALTAS y BAJAS: si un aparato
// ya descubierto cambia de nombre o de estado no salta ninguna señal del objeto raíz. En un
// escaneo es la norma (BlueZ publica la MAC y resuelve el nombre segundos después), así que se
// escucha a cada aparato. Las suscripciones se rehacen en cada `actualizar()`, sueltan las de los
// que ya no están y deben soltarse todas al salir de la vista: fuera de ella `actualizar()` no
// corre y los aparatos dados de baja quedarían retenidos con sus manejadores.

import GLib from "gi://GLib"

// `trusted` no está: ni la fila ni el orden lo usan (al emparejar llega junto a `paired`).
const PROPIEDADES = [
  "notify::alias", "notify::name", "notify::icon",
  "notify::connected", "notify::paired",
]

export function crearListaDispositivosBluetooth({
  bluetooth,
  estaEnVista,
  puedeActualizar,
  publicar,
}: {
  bluetooth: { get_devices: () => any[] }
  estaEnVista: () => boolean
  puedeActualizar: () => boolean
  publicar: (dispositivos: any[]) => void
}) {
  const senales = new Map<any, number[]>()
  let pendiente: number | null = null

  const enlazar = (lista: any[]) => {
    const vivos = new Set(lista)
    for (const [dispositivo, ids] of senales) {
      if (vivos.has(dispositivo)) continue
      for (const id of ids) { try { dispositivo.disconnect(id) } catch {} }
      senales.delete(dispositivo)
    }
    for (const dispositivo of lista) {
      if (senales.has(dispositivo)) continue
      const ids: number[] = []
      for (const senal of PROPIEDADES) {
        try { ids.push(dispositivo.connect(senal, programar)) } catch {}
      }
      senales.set(dispositivo, ids)
    }
  }

  const cancelarPendiente = () => {
    if (pendiente !== null) GLib.source_remove(pendiente)
    pendiente = null
  }

  /** Lectura inmediata, para las acciones del usuario. Absorbe la que hubiera programada. */
  const actualizar = () => {
    cancelarPendiente()
    if (!puedeActualizar()) return
    const dispositivos = bluetooth.get_devices()
    enlazar(dispositivos)
    publicar(dispositivos)
  }

  // Cada lectura es cara (la lista se reparte y reordena entera) y un solo cambio dispara varias
  // señales: las señales la piden aquí y se atiende una vez en el siguiente idle. La guarda de vista
  // va aquí dentro, no alrededor del `connect`: evaluada al dar de alta quedaría congelada.
  const programar = () => {
    if (!estaEnVista() || pendiente !== null) return
    pendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      pendiente = null
      if (estaEnVista()) actualizar()
      return GLib.SOURCE_REMOVE
    })
  }

  const desconectarTodos = () => enlazar([])
  const liberar = () => {
    cancelarPendiente()
    desconectarTodos()
  }

  return { actualizar, programar, desconectarTodos, liberar }
}
