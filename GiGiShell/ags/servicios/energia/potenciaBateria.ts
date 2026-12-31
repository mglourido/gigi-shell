import Gio from "gi://Gio"
import GLib from "gi://GLib"

type ConsumidorPotencia = (vatios: number | null) => void

const SUMINISTROS = "/sys/class/power_supply"
const INTERVALO_LECTURA_MS = 4000
const consumidores = new Set<ConsumidorPotencia>()
const decodificador = new TextDecoder()
let temporizador: number | null = null
let potenciaInstantanea: number | null = null
let lecturaEnCurso = false
// Se resuelve al empezar a mirar, no en cada vuelta. Solo se guarda si existe, así que un fallo
// transitorio se reintenta en la siguiente lectura.
let rutaPotencia: string | null = null

function atributo(ruta: string): string {
  try {
    return decodificador.decode(GLib.file_get_contents(ruta)[1]).trim()
  } catch (_) {
    return ""
  }
}

/** Las baterías del equipo, con el criterio de `hypr/scripts/lib/bateria.sh`. */
function bateriasDelEquipo(): string[] {
  const baterias: string[] = []
  try {
    const hijos = Gio.File.new_for_path(SUMINISTROS)
      .enumerate_children("standard::name", Gio.FileQueryInfoFlags.NONE, null)
    for (let info = hijos.next_file(null); info; info = hijos.next_file(null)) {
      const ruta = `${SUMINISTROS}/${info.get_name()}`
      if (atributo(`${ruta}/type`) === "Battery" && atributo(`${ruta}/scope`) !== "Device"
        && atributo(`${ruta}/present`) !== "0") baterias.push(ruta)
    }
    hijos.close(null)
  } catch (_) {}
  return baterias
}

/** Solo con UNA batería: con dos, la cifra de una engañaría y quien consume tira de
 *  `energyRate`, que UPower ya suma. */
function obtenerRutaPotencia(): string | null {
  if (rutaPotencia) return rutaPotencia
  const baterias = bateriasDelEquipo()
  const ruta = baterias.length === 1 ? `${baterias[0]}/power_now` : ""
  rutaPotencia = ruta && GLib.file_test(ruta, GLib.FileTest.EXISTS) ? ruta : null
  return rutaPotencia
}

function interpretarMicrovatios(bytes: Uint8Array): number | null {
  const microvatios = Number(decodificador.decode(bytes).trim())
  return Number.isFinite(microvatios) && microvatios >= 0
    ? microvatios / 1_000_000
    : null
}

function notificarConsumidores() {
  for (const consumidor of [...consumidores]) {
    try {
      consumidor(potenciaInstantanea)
    } catch (error) {
      console.error("Error notificando la potencia instantanea de la bateria", error)
    }
  }
}

function publicar(vatios: number | null) {
  potenciaInstantanea = vatios
  notificarConsumidores()
}

/**
 * Lee `power_now` sin bloquear el hilo de GTK: en una batería ACPI esa lectura evalúa
 * `_BST`, que pasa por el controlador embebido y puede tardar. Si una lectura sigue en
 * vuelo al vencer la siguiente, se salta esa vuelta en vez de apilar otra.
 */
function actualizarPotencia() {
  if (lecturaEnCurso) return
  const ruta = obtenerRutaPotencia()
  if (!ruta) {
    publicar(null)
    return
  }
  lecturaEnCurso = true
  try {
    Gio.File.new_for_path(ruta).load_contents_async(null, (archivo, resultado) => {
      lecturaEnCurso = false
      let vatios: number | null = null
      try {
        const [correcto, bytes] = archivo!.load_contents_finish(resultado)
        if (correcto) vatios = interpretarMicrovatios(bytes)
      } catch (_) {
        rutaPotencia = null
      }
      // Sin nadie escuchando (el puntero salió mientras se leía) no se publica nada.
      if (consumidores.size > 0) publicar(vatios)
    })
  } catch (_) {
    lecturaEnCurso = false
    rutaPotencia = null
    publicar(null)
  }
}

function detenerTemporizador() {
  if (temporizador === null) return
  try {
    GLib.source_remove(temporizador)
  } catch (_) {}
  temporizador = null
}

function iniciarTemporizador() {
  if (temporizador !== null || consumidores.size === 0) return
  rutaPotencia = null // la extraíble pudo ponerse o quitarse desde la última vez
  actualizarPotencia()
  try {
    temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVALO_LECTURA_MS, () => {
      if (consumidores.size === 0) {
        temporizador = null
        return GLib.SOURCE_REMOVE
      }
      actualizarPotencia()
      return GLib.SOURCE_CONTINUE
    })
  } catch (error) {
    temporizador = null
    console.error("No se pudo iniciar la lectura periodica de potencia de la bateria", error)
  }
}

/**
 * Comparte una sola lectura periodica de `power_now` entre todas las barras.
 * La primera suscripcion lanza una lectura inmediata (asíncrona: hasta que llega, el
 * consumidor tira de `energyRate` de UPower) y la ultima en cerrarse detiene el sondeo.
 */
export function suscribirPotenciaBateria(consumidor: ConsumidorPotencia): () => void {
  consumidores.add(consumidor)
  if (consumidores.size === 1) iniciarTemporizador()
  else {
    try {
      consumidor(potenciaInstantanea)
    } catch (error) {
      console.error("Error entregando la potencia instantanea de la bateria", error)
    }
  }

  let suscripcionActiva = true
  return () => {
    if (!suscripcionActiva) return
    suscripcionActiva = false
    consumidores.delete(consumidor)
    if (consumidores.size === 0) detenerTemporizador()
  }
}
