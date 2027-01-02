// La miniatura en vivo de un escritorio y su fondo: cómo se lanza el ayudante, qué pasa con sus
// fotogramas, el aviso si no arranca y que cerrar lo mate.
import assert from "node:assert/strict"
import test from "node:test"
import { universal } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { sistema, turno } from "../../../servicios/energia/_falsos.ts"
import { procesos, Subprocess } from "../../../_procesos.ts"

let consulta = ": DP-X: 2048x1152, scale: 1.25, currently displaying: image: /falso/fondo.png\n: DP-Y: 1x1, currently displaying: color: 000000\n"
const leidas: string[] = []
let cancelado = false
let recogidas = 0

let disponibles = 0
let porLlenar: ((r: unknown) => void) | null = null
const flujo = {
  get_available: () => disponibles,
  fill_async: (_n: number, _p: number, _c: unknown, cb: (f: unknown, r: unknown) => void) => { porLlenar = (r) => cb(null, r) },
  fill_finish: (r: number) => { disponibles += r; return r },
  read_bytes: (n: number) => { disponibles -= n; return "bytes" },
}

let vista: any, fondo: any
if (!sinAgs) {
  const Gio = {
    Cancellable: class { cancel() { cancelado = true } is_cancelled() { return cancelado } },
    Subprocess: { new: (argv: string[]) => Object.assign(Subprocess.new(argv), { get_stdin_pipe: () => ({}), get_stdout_pipe: () => ({}) }) },
    SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
    BufferedInputStream: { new_sized: () => flujo },
    File: { new_for_path: (r: string) => ({ read_async: (_p: number, _c: unknown, cb: (a: unknown, l: unknown) => void) => {
      leidas.push(r); cb({ read_finish: () => "flujo" }, {})
    } }) },
  }
  const dobles = {
    "gi://Gio": { default: Gio },
    "gi://Gdk": { default: { MemoryFormat: {}, MemoryTexture: { new: (a: number, b: number) => `textura ${a}x${b}` },
      Texture: { new_for_pixbuf: (p: string) => `textura de ${p}` } } },
    "gi://GdkPixbuf": { default: { Pixbuf: {
      new_from_stream_at_scale_async: (_f: unknown, w: number, h: number, _a: boolean, _c: unknown, cb: (x: unknown, r: unknown) => void) => cb(null, `${w}x${h}`),
      new_from_stream_finish: (r: string) => r,
    } } },
    system: { default: { gc: () => { recogidas++ } } },
    "ags/gtk4": { Gtk: universal("Gtk") },
  }
  vista = await cargarTsx("ags/modulos/barra/escritorios/vistaEnVivo.ts", { dobles })
  fondo = await cargarTsx("ags/servicios/escritorios/fondoMiniatura.ts", { dobles })
  sistema.responder = () => consulta
}

const eventos = () => {
  const vistos: string[] = []
  return { vistos, alFotograma: (t: string) => { vistos.push(t) }, alNoDisponible: () => { vistos.push("no disponible") } }
}

test("lanza el ayudante con el escritorio y el tamaño, y entrega cada fotograma completo", { skip: sinAgs }, () => {
  procesos.vaciar()
  cancelado = false
  disponibles = 0
  recogidas = 0
  const e = eventos()
  const parar = vista.iniciarVistaEnVivo("3", 2, 2, [1, 2, 3, 4], e)
  assert.deepEqual(procesos.ultimo().argv.slice(1),
    ["--escritorio", "3", "--ancho", "2", "--alto", "2", "--intervalo-ms", "33", "--recorte", "1,2,3,4"])
  assert.match(procesos.ultimo().argv[0], /gigishell-vista-escritorio$/)
  porLlenar!(10)
  assert.deepEqual(e.vistos, [], "medio fotograma no se pinta")
  porLlenar!(6 + 16 * 14)
  assert.equal(e.vistos.length, 15)
  assert.equal(recogidas, 1, "cada 15 fotogramas se fuerza la recolección")
  parar()
  assert.deepEqual(procesos.ultimo().senales, [9])
  porLlenar!(0)
  assert.ok(!e.vistos.includes("no disponible"), "cerrado a propósito no es un fallo")
})

test("avisa si el ayudante no arranca o termina sin dar nada", { skip: sinAgs }, () => {
  procesos.vaciar()
  cancelado = false
  disponibles = 0
  procesos.fallaAlLanzar = true
  const sinBinario = eventos()
  vista.iniciarVistaEnVivo("1", 2, 2, [], sinBinario)()
  assert.deepEqual(sinBinario.vistos, ["no disponible"])
  procesos.fallaAlLanzar = false
  const mudo = eventos()
  vista.iniciarVistaEnVivo("1", 2, 2, [], mudo)
  porLlenar!(0)
  assert.deepEqual(mudo.vistos, ["no disponible"])
})

test("el fondo de la miniatura es el de SU salida, al doble de tamaño", { skip: sinAgs }, async () => {
  cancelado = false
  const cargadas: string[] = []
  fondo.cargarFondoMiniatura("DP-X", 100, 50, (t: string) => cargadas.push(t))
  await turno()
  assert.deepEqual(leidas, ["/falso/fondo.png"])
  assert.deepEqual(cargadas, ["textura de 200x100"])
  for (const salida of ["DP-Y", "DP-Z"]) fondo.cargarFondoMiniatura(salida, 100, 50, (t: string) => cargadas.push(t))
  await turno()
  assert.equal(cargadas.length, 1, "un color o una salida ausente no cargan nada")
  const cancelar = fondo.cargarFondoMiniatura("DP-X", 100, 50, (t: string) => cargadas.push(t))
  cancelar()
  await turno()
  assert.equal(cargadas.length, 1, "cerrada antes de tiempo: no llama")
})
