// Protocolo con `gigishell-vista-escritorio --sesiones`: órdenes por líneas a su stdin y, de vuelta,
// cabecera de 4 bytes (clave, little-endian) seguida de los píxeles.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../servicios/energia/_falsos.ts"

const escritos: string[] = []
let argumentos: string[] = []
let sinBinario = false
let matado = false
// Dos fotogramas de 2x1 y después, nada.
const bytes = [new Uint8Array([7, 0, 0, 0]), "uno", new Uint8Array([1, 1, 0, 0]), "dos"]
simular({
  "gi://GLib": { default: { get_home_dir: () => "/falso/casa", PRIORITY_DEFAULT: 0, Bytes: class { b: Uint8Array; constructor(b: Uint8Array) { this.b = b } } } },
  system: { default: { gc: () => {} } },
  "gi://Gdk": { default: { MemoryFormat: {}, MemoryTexture: { new: (_w: number, _h: number, _f: unknown, datos: unknown) => datos } } },
  "gi://Gio": {
    default: {
      Cancellable: class { c = false; cancel() { this.c = true } is_cancelled() { return this.c } },
      SubprocessFlags: {},
      Subprocess: {
        new: (argv: string[]) => {
          if (sinBinario) throw new Error("no existe")
          argumentos = argv
          return {
            get_stdout_pipe: () => null,
            get_stdin_pipe: () => ({ write_bytes: (b: any) => escritos.push(new TextDecoder().decode(b.b)) }),
            force_exit: () => { matado = true },
          }
        },
      },
      BufferedInputStream: {
        new_sized: () => ({
          get_available: () => (bytes.length ? 12 : 0),
          fill_async: () => {},
          read_bytes: () => { const v = bytes.shift()!; return v instanceof Uint8Array ? { get_data: () => v } : v },
        }),
      },
    },
  },
})
const { iniciarCapturaEscritorios } = await import("../../../../ags/modulos/vista-escritorios/capturaEscritorios.ts")
const opciones = { ancho: 2, alto: 1, intervaloMs: 33, recorte: [0, 48, 0, 0], buferes: 3, imagenFija: false }

test("cada fotograma llega con su clave, y las órdenes van una por línea", () => {
  const vistos: unknown[] = []
  console.error = () => {}
  const captura = iniciarCapturaEscritorios({
    ...opciones, imagenFija: true,
    alFotograma: (clave, textura) => { vistos.push([clave, textura]); if (clave === 7) throw new Error("consumidor") },
  })
  // Un fallo del consumidor no corta la lectura.
  assert.deepEqual(vistos, [[7, "uno"], [257, "dos"]])
  assert.deepEqual(argumentos.slice(1), ["--sesiones", "--ancho", "2", "--alto", "1", "--intervalo-ms", "33",
    "--recorte", "0,48,0,0", "--buferes", "3", "--imagen-fija"])
  captura.anadir(3, "3")
  captura.anadir(4, "mal\nnombre")
  captura.quitar(3)
  assert.deepEqual(escritos, ["+3 3\n", "-3\n"])
  captura.detener()
  assert.equal(matado, true)
})

test("sin el binario devuelve órdenes vacías en vez de lanzar", () => {
  sinBinario = true
  const captura = iniciarCapturaEscritorios({ ...opciones, alFotograma: () => {} })
  captura.anadir(1, "1")
  captura.quitar(1)
  captura.detener()
})
