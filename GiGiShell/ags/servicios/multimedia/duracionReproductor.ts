import GLib from "gi://GLib"
import { leerDuracionPublicada, prepararDuracionFirefox } from "./controlReproductor"
import { isLiveStreamLength, resolveMediaLengthSeconds } from "./mediaProgress"

export interface ReproductorProgreso {
  bus_name: string
  title?: string | null
  trackid?: string | null
  length?: number
  position: number
  can_seek?: boolean
  can_pause?: boolean
  can_play?: boolean
  get_meta?(clave: string): { deep_unpack(): unknown } | null
}

export function clavePista(p: ReproductorProgreso): string {
  return `${p.bus_name}\0${p.trackid ?? ""}\0${p.title ?? ""}`
}

interface Recuperacion {
  intentos: number
  preparandoFirefox: boolean
  enCurso: boolean
  segundos: number | null
}

/** Lee la duración de MPRIS y recupera metadatos cuando Astal todavía no los tiene. */
export function crearDuracionReproductor(alRecuperar: (p: ReproductorProgreso, clave: string) => void) {
  const recuperaciones = new Map<string, Recuperacion>()
  const esperas = new Set<number>()
  let cerrado = false

  function leer(p: ReproductorProgreso, prepararFirefox: boolean): number | null {
    let metadato: unknown
    try { metadato = p.get_meta?.("mpris:length")?.deep_unpack() } catch {}
    const directa = resolveMediaLengthSeconds(p.length, metadato)
    if (directa !== null || isLiveStreamLength(p.length, metadato) || !p.bus_name) return directa

    const clave = clavePista(p)
    let recuperacion = recuperaciones.get(clave)
    if (!recuperacion) {
      recuperacion = { intentos: 0, preparandoFirefox: false, enCurso: false, segundos: null }
      recuperaciones.set(clave, recuperacion)
      if (recuperaciones.size > 32) {
        const primera = recuperaciones.keys().next()
        if (!primera.done) recuperaciones.delete(primera.value)
      }
    }

    const r = recuperacion
    if (r.segundos !== null) return r.segundos

    // Los directos se descartan arriba. Pause + Play interrumpiría su audio.
    if (prepararFirefox && p.can_pause && p.can_play && !r.preparandoFirefox &&
        p.bus_name.toLowerCase().includes("firefox")) {
      r.preparandoFirefox = true
      if (prepararDuracionFirefox(p.bus_name)) {
        const espera = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
          esperas.delete(espera)
          alRecuperar(p, clave)
          return GLib.SOURCE_REMOVE
        })
        esperas.add(espera)
        return null
      }
    }

    if (r.enCurso || r.intentos >= 3) return null
    r.enCurso = true
    r.intentos++
    void leerDuracionPublicada(p.bus_name).then((salida) => {
      if (cerrado || recuperaciones.get(clave) !== r) return
      r.segundos = resolveMediaLengthSeconds(0, salida.trim())
      if (r.segundos !== null) alRecuperar(p, clave)
    }).catch(() => {}).finally(() => { r.enCurso = false })
    return null
  }

  function cerrar() {
    cerrado = true
    for (const espera of esperas) GLib.source_remove(espera)
    esperas.clear()
    recuperaciones.clear()
  }

  return { leer, cerrar }
}
