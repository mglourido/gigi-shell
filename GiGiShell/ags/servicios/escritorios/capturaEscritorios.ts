import Gdk from "gi://Gdk"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import System from "system"
import { iniciarProcesoCapturaEscritorio } from "./procesoCaptura"
import { esperarBytesBinarios } from "../../utilidades/leerBloqueBinario"

const BYTES_CABECERA = 4
/** El recolector de JS no percibe el peso de las texturas: ver `modulos/barra/CLAUDE.md`. Se cuenta
 * en bytes porque aquí una textura mide de 1 a 11 MB. */
const BYTES_ENTRE_RECOLECCIONES = 64 * 1024 * 1024

export interface OpcionesCapturaEscritorios {
  ancho: number
  alto: number
  intervaloMs: number
  intervaloRespaldoMs?: number
  recorte: readonly number[]
  buferes: number
  imagenFija: boolean
  soloRefinado?: boolean
  alFotograma: (clave: number, textura: Gdk.Texture) => void
}

/** Lanza el ayudante en modo `--sesiones`. Si el nombre de un escritorio lleva salto de línea no
 * se envía: rompería el protocolo por líneas. */
export function iniciarCapturaEscritorios(o: OpcionesCapturaEscritorios) {
  const cancelable = new Gio.Cancellable()
  const bytesFotograma = o.ancho * o.alto * 4
  const argumentos = [
    "--sesiones",
    "--ancho", String(o.ancho),
    "--alto", String(o.alto),
    "--intervalo-ms", String(o.intervaloMs),
    "--recorte", o.recorte.join(","),
    "--buferes", String(o.buferes),
  ]
  if (o.intervaloRespaldoMs) argumentos.push("--intervalo-respaldo-ms", String(o.intervaloRespaldoMs))
  if (o.imagenFija) argumentos.push("--imagen-fija")
  if (o.soloRefinado) argumentos.push("--solo-refinado")

  let proceso: ReturnType<typeof iniciarProcesoCapturaEscritorio>
  try {
    // stdin queda en un tubo abierto: el ayudante termina cuando se cierra, también si AGS muere.
    proceso = iniciarProcesoCapturaEscritorio(argumentos)
  } catch (_) {
    // Sin binario las miniaturas se quedan con el fondo y su rótulo.
    return { anadir: () => {}, quitar: () => {}, detener: () => {} }
  }

  let entrada: Gio.BufferedInputStream
  try {
    entrada = Gio.BufferedInputStream.new_sized(proceso.salida, BYTES_CABECERA + bytesFotograma)
  } catch (error) {
    proceso.detener()
    throw error
  }
  const stdin = proceso.entrada
  const codificador = new TextEncoder()
  let bytesDesdeRecoleccion = 0

  const leer = () =>
    esperarBytesBinarios(entrada, BYTES_CABECERA + bytesFotograma, GLib.PRIORITY_DEFAULT, cancelable, lectura)
  // Fuera de `leer`: así no se crean de nuevo en cada fotograma.
  const lectura = {
    alDisponible: () => {
      try {
        // Cabecera y datos por separado: `get_data` copia, y copiar 11 MB a JS es lo que se evita.
        const cabecera = entrada.read_bytes(BYTES_CABECERA, null).get_data()!
        const clave = new DataView(cabecera.buffer, cabecera.byteOffset, BYTES_CABECERA).getUint32(0, true)
        const datos = entrada.read_bytes(bytesFotograma, null)
        try {
          o.alFotograma(clave, Gdk.MemoryTexture.new(
            o.ancho, o.alto, Gdk.MemoryFormat.B8G8R8A8_PREMULTIPLIED, datos, o.ancho * 4,
          ))
        } catch (error) {
          // Un fallo del consumidor no debe cortar la lectura: si no, el ayudante se bloquea escribiendo.
          console.error("Vista de escritorios: fotograma descartado:", error)
        }
        bytesDesdeRecoleccion += bytesFotograma
        if (bytesDesdeRecoleccion >= BYTES_ENTRE_RECOLECCIONES) {
          bytesDesdeRecoleccion = 0
          System.gc()
        }
        leer()
      } catch (error) {
        console.error("Vista de escritorios:", error)
        cancelable.cancel()
        proceso.detener()
      }
    },
    alFin: () => {},
    alError: (error: unknown) => { if (!cancelable.is_cancelled()) console.error("Vista de escritorios:", error) },
  }
  try { leer() } catch (error) {
    cancelable.cancel()
    proceso.detener()
    throw error
  }

  const orden = (texto: string) => {
    try {
      stdin.write_bytes(new GLib.Bytes(codificador.encode(`${texto}\n`)), null)
    } catch (_) {
      // El ayudante ya terminó o se está cerrando.
    }
  }

  return {
    anadir: (clave: number, nombre: string) => {
      if (!nombre.includes("\n")) orden(`+${clave} ${nombre}`)
    },
    quitar: (clave: number) => orden(`-${clave}`),
    detener: () => {
      cancelable.cancel()
      proceso.detener()
    },
  }
}
