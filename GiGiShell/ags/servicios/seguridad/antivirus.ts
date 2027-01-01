// servicios/seguridad/antivirus.ts — la cola y el historial del antivirus, para Ajustes.
//
// Todo es de gigishell-eventd (`eventd/src/cola.rs`): aquí se leen sus dos JSON y se le piden los
// cambios con `--pedir`. AGS no escribe ninguno de los dos.
//
// Solo se vigila mientras alguien mira (`observarAntivirus`, desde el montaje de la vista): con
// Ajustes cerrado no hay monitores de fichero ni reloj. El reloj de 1 s existe además solo si hay
// algo en marcha, y es lo único periódico: el estado llega por `Gio.FileMonitor`.

import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { createState, onCleanup } from "ags"
import { execAsync } from "ags/process"
import { HISTORIAL_VACIO, leerHistorial, leerVivo, type Historial, type Ruta, type Vivo } from "./antivirusDatos"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

const FICHERO_VIVO = `${GLib.get_user_runtime_dir()}/gigishell-antivirus.json`
const FICHERO_HISTORIAL = `${GLib.get_user_config_dir()}/gigishell/antivirus.json`
const EVENTD = `${GLib.get_home_dir()}/.local/bin/gigishell-eventd`
const ANALIZAR = rutaScriptHypr("scan-file.sh")

/** `null`: no hay monitor en marcha que lo escriba. */
export const [vivo, establecerVivo] = createState<Vivo | null>(null)
export const [historial, establecerHistorial] = createState<Historial>(HISTORIAL_VACIO)
/** Epoch en segundos; solo avanza con algo en marcha y la vista abierta. */
export const [ahora, establecerAhora] = createState(0)
/** La última orden no se pudo cumplir. */
export const [ordenRechazada, establecerOrdenRechazada] = createState(false)

let observadores = 0
let monitores: Gio.FileMonitor[] = []
let relojId: ReturnType<typeof setInterval> | null = null

function leer(ruta: string): string {
  try {
    return new TextDecoder().decode(GLib.file_get_contents(ruta)[1])
  } catch {
    return ""
  }
}

const marcarHora = () => establecerAhora(Math.floor(Date.now() / 1000))

function ajustarReloj(): void {
  const v = observadores > 0 ? vivo.get() : null
  const enMarcha = v !== null && [...v.forzados, ...v.automaticos].some((f) => f.inicio !== null)
  if (enMarcha && relojId === null) {
    marcarHora()
    relojId = setInterval(marcarHora, 1000)
  } else if (!enMarcha && relojId !== null) {
    clearInterval(relojId)
    relojId = null
  }
}

function releerVivo(): void {
  const v = leerVivo(leer(FICHERO_VIVO))
  // Si al monitor lo mataron, su último estado sigue en disco: no es verdad.
  establecerVivo(v && GLib.file_test(`/proc/${v.pid}`, GLib.FileTest.EXISTS) ? v : null)
  ajustarReloj()
}

const releerHistorial = () => establecerHistorial(leerHistorial(leer(FICHERO_HISTORIAL)))

/** Vigila la carpeta, no el fichero: se reemplaza con un renombrado en cada escritura. */
function vigilar(ruta: string, alCambiar: () => void): void {
  try {
    const nombre = GLib.path_get_basename(ruta)
    const monitor = Gio.File.new_for_path(GLib.path_get_dirname(ruta)).monitor_directory(Gio.FileMonitorFlags.NONE, null)
    monitor.connect("changed", (_m, archivo: Gio.File, otro: Gio.File | null) => {
      if (archivo?.get_basename() === nombre || otro?.get_basename() === nombre) alCambiar()
    })
    monitores.push(monitor)
  } catch (e) {
    console.error("[antivirus] no se pudo vigilar:", ruta, e)
  }
}

/** Mantiene los estados al día mientras viva el ámbito que llama. */
export function observarAntivirus(): void {
  if (++observadores === 1) {
    establecerOrdenRechazada(false)
    vigilar(FICHERO_VIVO, releerVivo)
    vigilar(FICHERO_HISTORIAL, releerHistorial)
    releerVivo()
    releerHistorial()
  }
  onCleanup(() => {
    if (--observadores > 0) return
    for (const monitor of monitores) monitor.cancel()
    monitores = []
    ajustarReloj()
  })
}

/** Una ruta que no es UTF-8 no cabe en una cadena de JS: bash la recompone de sus bytes. */
function conRuta(orden: string[], r: Ruta): string[] {
  if (!r.rutaHex) return [...orden, r.ruta]
  const bytes = r.rutaHex.replace(/../g, (b) => `\\x${b}`)
  return ["bash", "-c", 'r=$(printf "%b." "$1"); shift; exec "$@" "${r%.}"', "bash", bytes, ...orden]
}

/** `true` si se cumplió. */
async function ejecutar(orden: string[]): Promise<boolean> {
  try {
    await execAsync(prioridadNormal(orden))
    establecerOrdenRechazada(false)
    return true
  } catch (e) {
    console.error("[antivirus]", orden[0], e)
    establecerOrdenRechazada(true)
    return false
  }
}

const pedir = (orden: string, r: Ruta) => ejecutar(conRuta([EVENTD, "--pedir", orden], r))

/** Con el script y no con `--pedir`: sin monitor, analiza él mismo. */
export const analizar = (r: Ruta) => ejecutar(conRuta([ANALIZAR], r))
/** El informe público de VirusTotal, en el navegador. */
export const verInforme = (sha256: string) => execAsync(prioridadNormal(["xdg-open", `https://www.virustotal.com/gui/file/${sha256}`])).catch(() => {})
export const cancelarAnalisis = (id: string) => pedir("cancelar", { ruta: id })
export const ignorarAnalisis = (r: Ruta) => pedir("ignorar-analisis", r)
export const atenderAnalisis = (r: Ruta) => pedir("atender-analisis", r)
export const ignorarAmenaza = (id: string) => pedir("ignorar-amenaza", { ruta: id })
export const atenderAmenaza = (id: string) => pedir("atender-amenaza", { ruta: id })
