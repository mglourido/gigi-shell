// Punto dulce de cada aparato de audio: el volumen que el usuario marcó como óptimo.
//
// Es SOLO una marca visual en las barras de volumen (Quick Settings y OSD): nada de aquí escribe
// en el hardware (el botón que lleva el volumen a la marca vive en la tarjeta de Quick Settings). Por eso no vive en `audioPresets.json`, cuyas claves se aplican al aparecer el
// aparato y además siguen al volumen real: una marca guardada allí se movería sola.
//
// Los valores van en la escala CRUDA de PipeWire, como los presets; quien pinta los convierte.

import { createState } from "ags"
import { cargarJson, rutaConfig, saveJsonAsync } from "../almacenamiento/json"

const RUTA = rutaConfig("puntosDulces.json")

function cargar(): Record<string, number> {
  const leido = cargarJson<unknown>(RUTA, {}, "puntosDulces")
  if (leido === null || typeof leido !== "object") return {}
  return Object.fromEntries(
    Object.entries(leido).filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v >= 0),
  )
}

const [puntosDulces, setPuntosDulces] = createState<Record<string, number>>(cargar())
/** Volumen marcado por aparato; la clave es la de `claveDispositivo`. */
export { puntosDulces }

/** Marca `volumen` como punto dulce del aparato. Sustituye al que hubiera. */
export function fijarPuntoDulce(clave: string, volumen: number): void {
  if (!Number.isFinite(volumen)) return
  const nuevos = { ...puntosDulces.get(), [clave]: volumen }
  setPuntosDulces(nuevos)
  saveJsonAsync(RUTA, nuevos, "puntosDulces")
}
