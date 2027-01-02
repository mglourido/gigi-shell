import GLib from "gi://GLib"
import type { MonitorActual } from "./hyprland"

type LeerMonitores = () => Promise<MonitorActual[] | null>
type PublicarMonitores = (monitores: MonitorActual[]) => void

/** Firma solo los campos que cambian el estado que consumen los ajustes de pantalla. */
export function firmaMonitores(monitores: MonitorActual[]): string {
  return monitores.map((m) =>
    `${m.name}|${m.description}|${m.x},${m.y}|${m.colorManagementPreset}|${m.bitdepth}|${m.width}x${m.height}@${Math.round(m.refreshRate)}|${m.scale}|${m.vrr}|${m.currentFormat}|${m.disabled}|${m.mirrorOf}|${m.focused}|${m.transform}|${(m.availableModes || []).join(",")}`
  ).join(";")
}

/** Poller ref-counted: consulta al compositor solo mientras hay consumidores de la lista. */
export function crearPollerMonitores(
  leer: LeerMonitores,
  publicar: PublicarMonitores,
  intervaloMs = 2000,
) {
  let ultimaFirma = ""
  let idTemporizador: number | null = null
  let referencias = 0

  async function refresh(): Promise<void> {
    try {
      const lista = await leer()
      if (!lista) return
      const firma = firmaMonitores(lista)
      if (firma !== ultimaFirma) {
        ultimaFirma = firma
        publicar(lista)
      }
    } catch { /* el siguiente tick vuelve a consultar */ }
  }

  function acquire(): void {
    if (idTemporizador === null) {
      void refresh()
      idTemporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervaloMs, () => {
        void refresh()
        return GLib.SOURCE_CONTINUE
      })
    }
    referencias++
  }

  function release(): void {
    referencias = Math.max(0, referencias - 1)
    if (referencias === 0 && idTemporizador !== null) {
      const anterior = idTemporizador
      idTemporizador = null
      GLib.source_remove(anterior)
    }
  }

  return { refresh, acquire, release }
}
