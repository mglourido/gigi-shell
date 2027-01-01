import GLib from "gi://GLib"
import { bytesPorSegundo, formatearVelocidad, sumarBytesInterfaces, type BytesRed } from "./velocidadRed.ts"

export function observarVelocidadRed(publicar: (velocidad: { up: string, down: string }) => void): () => void {
  let anterior: (BytesRed & { tiempo: number }) | undefined
  let ultima: { up: string, down: string } | undefined
  const decodificar = new TextDecoder()
  function muestrear() {
    try {
      const [ok, contenido] = GLib.file_get_contents("/proc/net/dev")
      if (!ok) return
      const actual = { ...sumarBytesInterfaces(decodificar.decode(contenido)), tiempo: Date.now() }
      if (anterior) {
        const segundos = (actual.tiempo - anterior.tiempo) / 1000
        const down = formatearVelocidad(bytesPorSegundo(anterior.bajada, actual.bajada, segundos))
        const up = formatearVelocidad(bytesPorSegundo(anterior.subida, actual.subida, segundos))
        if (down !== ultima?.down || up !== ultima?.up) {
          ultima = { down, up }
          publicar(ultima)
        }
      }
      anterior = actual
    } catch (error) {
      console.warn("No se pudo leer la velocidad de red:", error)
    }
  }

  muestrear()
  const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
    muestrear()
    return GLib.SOURCE_CONTINUE
  })
  return () => GLib.source_remove(timer)
}
