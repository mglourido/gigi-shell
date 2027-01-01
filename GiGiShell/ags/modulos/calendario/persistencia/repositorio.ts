// Acceso a disco del calendario. Es la única pieza de `persistencia/` que toca GLib; el esquema y
// la migración son puros y se prueban con `node --test`.
//
// El calendario vive en XDG. Se admite el almacén antiguo tanto junto al enlace de AGS
// como en su ubicación histórica bajo el home.

import GLib from "gi://GLib"
import {
  cargarJsonCrudo,
  rutaConfig,
  saveJsonAsync,
} from "../../../servicios/almacenamiento/json.ts"
import { archivoVacio, escribirArchivo, leerArchivo } from "./esquema.ts"
import type { ArchivoCalendario } from "./esquema.ts"
import { migrarArchivoAntiguo } from "./migracion.ts"

export const RUTA_CALENDARIO = rutaConfig("calendario.json")
export const RUTA_ANTIGUA = `${GLib.get_user_config_dir()}/ags/calendar-events.json`
const RUTA_HISTORICA = `${GLib.get_home_dir()}/.config/ags/calendar-events.json`
/** Tokens incrementales de Google. Vive aquí porque solo valen mientras los eventos sigan enteros. */
export const RUTA_SYNC = rutaConfig("google-calendar-sync.json")

const ETIQUETA = "calendario"
const DEMORA_GUARDADO_MS = 800

/** Id interno de un evento. No es el id remoto de Google. */
export function generarId(): string {
  return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Carga el calendario, migrando desde el formato antiguo la primera vez.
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

  const migrado = migrarDesdeRutaAntigua()
  if (migrado !== null) return migrado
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

/**
 * Migración de un solo uso.
 *
 * El orden importa y no es negociable: se ESCRIBE el destino y solo después se borra el origen. Al
 * revés, un fallo entre medias perdería los eventos. Y el borrado sí ocurre —no se deja una copia—
 * porque el origen está dentro del árbol versionado del repositorio.
 */
function migrarDesdeRutaAntigua(): ArchivoCalendario | null {
  const origen = [RUTA_ANTIGUA, RUTA_HISTORICA].find((ruta) => GLib.file_test(ruta, GLib.FileTest.EXISTS))
  if (!origen) return null

  const crudo = cargarJsonCrudo(origen, `${ETIQUETA} antiguo`)
  if (crudo === null) {
    console.warn(`[${ETIQUETA}] ${origen} ilegible; no se migra (el fichero se deja intacto)`)
    return null
  }

  const { archivo, migrados, descartados } = migrarArchivoAntiguo(crudo, generarId)

  // Escritura SÍNCRONA, la única del módulo: si el proceso muere entre el `replace_contents_async`
  // y su callback, el borrado de abajo ya se habría llevado el original. Es una vez en la vida.
  try {
    const dir = GLib.path_get_dirname(RUTA_CALENDARIO)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    GLib.file_set_contents(RUTA_CALENDARIO, JSON.stringify(escribirArchivo(archivo), null, 2))
  } catch (e) {
    console.error(`[${ETIQUETA}] no se pudo escribir la migración, se conserva el original:`, e)
    return archivo
  }

  try {
    if (GLib.unlink(origen) !== 0) console.warn(`[${ETIQUETA}] migrado, pero no se pudo borrar ${origen}`)
  } catch (e) {
    console.warn(`[${ETIQUETA}] migrado, pero no se pudo borrar ${origen}:`, e)
  }

  console.info(
    `[${ETIQUETA}] migrados ${migrados} evento(s) a ${RUTA_CALENDARIO}` +
      (descartados > 0 ? ` (${descartados} ilegibles descartados)` : ""),
  )
  return archivo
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
