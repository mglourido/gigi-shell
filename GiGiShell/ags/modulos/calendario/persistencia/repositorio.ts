// Acceso al archivo de calendario en el directorio XDG de GiGiShell.
import GLib from "gi://GLib"
import {
  cargarJsonCrudo,
  rutaConfig,
  saveJsonAsync,
} from "../../../servicios/almacenamiento/json.ts"
import { archivoVacio, escribirArchivo, leerArchivo } from "./esquema.ts"
import type { ArchivoCalendario } from "./esquema.ts"

export const RUTA_CALENDARIO = rutaConfig("calendario.json")
/** Tokens incrementales de Google. Vive aquí porque solo valen mientras los eventos sigan enteros. */
export const RUTA_SYNC = rutaConfig("google-calendar-sync.json")

const ETIQUETA = "calendario"
const DEMORA_GUARDADO_MS = 800

/** Id interno de un evento. No es el id remoto de Google. */
export function generarId(): string {
  return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Carga el calendario desde su almacén.
 *
 * Es **síncrona** a propósito, como el resto de almacenes del shell: el fichero es pequeño y el
 * panel necesita los eventos para pintar su primer frame. Lo que se saca del hilo de UI son las
 * escrituras, que ocurren muchas veces por sesión; esta lectura ocurre una.
 */
export function cargarCalendario(): ArchivoCalendario {
  const crudo = cargarJsonCrudo(RUTA_CALENDARIO, ETIQUETA)
  if (crudo !== null) {
    const { archivo, problemas } = leerArchivo(crudo)
    if (problemas.length > 0) {
      console.warn(`[${ETIQUETA}] ${RUTA_CALENDARIO}: ${problemas.join("; ")}`)
      apartarOriginal()
    }
    return archivo
  }

  if (GLib.file_test(RUTA_CALENDARIO, GLib.FileTest.EXISTS)) apartarOriginal()
  else GLib.unlink(RUTA_SYNC)

  return archivoVacio()
}

/**
 * Lo que no se ha podido leer desaparece con el siguiente guardado (basta abrir el panel con Google
 * conectado), así que antes se copia el original. Y se olvidan los tokens incrementales: con ellos
 * Google solo manda cambios y los eventos perdidos no volverían.
 */
function apartarOriginal(): void {
  const copia = `${RUTA_CALENDARIO}.ilegible-${Date.now()}`
  try {
    const [, contenido] = GLib.file_get_contents(RUTA_CALENDARIO)
    GLib.file_set_contents(copia, contenido)
    console.warn(`[${ETIQUETA}] original guardado en ${copia}`)
  } catch (e) {
    console.error(`[${ETIQUETA}] no se pudo copiar ${RUTA_CALENDARIO}:`, e)
  }
  GLib.unlink(RUTA_SYNC)
}

/** Agrupa cambios en ráfaga. Una sincronización también puede guardar de inmediato. */
export function crearGuardadoCalendario(obtener: () => ArchivoCalendario) {
  let temporizador = 0

  const cancelarProgramado = () => {
    if (!temporizador) return
    GLib.source_remove(temporizador)
    temporizador = 0
  }

  return {
    programar: () => {
      cancelarProgramado()
      temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEMORA_GUARDADO_MS, () => {
        temporizador = 0
        void guardarCalendarioYa(obtener())
        return GLib.SOURCE_REMOVE
      })
    },
    guardarAhora: () => {
      cancelarProgramado()
      return guardarCalendarioYa(obtener())
    },
  }
}

// Los guardados diferidos e inmediatos comparten el orden de escritura.
let ultimoGuardado = Promise.resolve(true)

function guardarCalendarioYa(archivo: ArchivoCalendario): Promise<boolean> {
  const datos = escribirArchivo(archivo)
  ultimoGuardado = ultimoGuardado.then(() =>
    new Promise<boolean>((resolver) => saveJsonAsync(RUTA_CALENDARIO, datos, ETIQUETA, undefined, resolver)),
  )
  return ultimoGuardado
}
