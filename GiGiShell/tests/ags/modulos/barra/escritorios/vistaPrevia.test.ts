// Vista previa de un escritorio: fondo sacado de `awww query`, fotogramas del ayudante Rust y
// avisos a Hyprland para que pinte ese escritorio solo mientras se mira.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, sistema, turno } from "../../../servicios/energia/_falsos.ts"

let sinAwww = false
const leidas: string[] = []
const texturas: unknown[] = []
let trozos: number[] = [], disponibles = 0, fallaLanzar = false, matado = 0, gc = 0
const lanzados: string[][] = []
let tubos = 0
class Cancelable { c = false; cancel() { this.c = true } is_cancelled() { return this.c } }
simular({
  "gi://Gdk": { default: {
    Texture: { new_for_pixbuf: (p: unknown) => `textura ${p}` },
    MemoryTexture: { new: (w: number, h: number, _f: unknown, _d: unknown, paso: number) => `${w}x${h}/${paso}` },
    MemoryFormat: { B8G8R8A8_PREMULTIPLIED: 1 },
  } },
  "gi://GdkPixbuf": { default: { Pixbuf: {
    new_from_stream_at_scale_async: (_f: unknown, w: number, h: number, _k: boolean, _c: unknown, cb: any) => cb(null, `${w}x${h}`),
    new_from_stream_finish: (r: string) => r,
  } } },
  "gi://Gio": { default: {
    Cancellable: Cancelable, SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
    File: { new_for_path: (r: string) => ({ read_async: (_p: number, _c: unknown, cb: any) => { leidas.push(r); cb({ read_finish: () => "flujo" }, {}) } }) },
    Subprocess: { new: (argv: string[], opciones: number) => {
      if (fallaLanzar) throw new Error("no está")
      lanzados.push(argv); tubos = opciones
      return { get_stdin_pipe: () => ({}), get_stdout_pipe: () => ({}), force_exit: () => matado++ }
    } },
    BufferedInputStream: { new_sized: () => ({
      get_available: () => disponibles,
      fill_async: (_n: number, _p: number, _c: unknown, cb: any) => { if (trozos.length) cb(null, {}) },
      fill_finish: () => { const t = trozos.shift()!; disponibles += t; return t },
      read_bytes: (n: number) => { disponibles -= n; return "bytes" },
    }) },
  } },
  "gi://GLib": { default: { get_home_dir: () => "/falso/casa", PRIORITY_DEFAULT: 0 } },
  system: { default: { gc: () => gc++ } },
  // Como el real: sin el binario no rechaza la promesa, lanza al crear el subproceso.
  "ags/process": { execAsync: (argv: string[]) => {
    if (sinAwww) throw new Error("No such file or directory")
    return execAsync(argv)
  } },
})
const base = "../../../../../ags/modulos/barra/escritorios"
const { cargarFondoMiniatura } = await import(`../../../../../ags/servicios/escritorios/fondoMiniatura.ts`)
const { iniciarVistaEnVivo } = await import(`${base}/vistaEnVivo.ts`)
const eventos = { alFotograma: (t: unknown) => texturas.push(t), alNoDisponible: () => texturas.push("no") }
beforeEach(() => { ejecutados.length = 0; leidas.length = 0; texturas.length = 0; lanzados.length = 0; trozos = []; disponibles = 0; fallaLanzar = false })

const QUERY = `: HDMI-A-9: 1920x1080, scale: 1, currently displaying: color: 000000
: eDP-9: 2560x1600, scale: 1.25, currently displaying: image: /f/con: dos puntos.png`

test("el fondo es el de esa salida y se pide al doble de tamaño", async () => {
  sistema.responder = () => QUERY
  cargarFondoMiniatura("eDP-9", 100, 50, (t: unknown) => texturas.push(t)); await turno()
  assert.deepEqual([ejecutados, leidas, texturas], [[["awww", "query"]], ["/f/con: dos puntos.png"], ["textura 200x100"]])
  cargarFondoMiniatura("HDMI-A-9", 1, 1, () => {}); await turno()
  assert.equal(leidas.length, 1)
})

test("cancelada o sin awww no carga nada", async () => {
  const cancelar = cargarFondoMiniatura("eDP-9", 1, 1, () => {})
  cancelar(); await turno()
  sistema.responder = () => Promise.reject(new Error("sin awww"))
  cargarFondoMiniatura("eDP-9", 1, 1, () => {}); await turno()
  assert.deepEqual(leidas, [])
})

test("lanza el ayudante con su orden y junta fotogramas completos", () => {
  trozos = [10, 22, ...Array(14).fill(32), 0]
  const parar = iniciarVistaEnVivo("3", 4, 2, [1, 2, 3, 4], eventos)
  assert.deepEqual(lanzados[0], ["/falso/casa/.local/bin/gigishell-vista-escritorio", "--escritorio", "3",
    "--ancho", "4", "--alto", "2", "--intervalo-ms", "33", "--recorte", "1,2,3,4"])
  assert.equal(tubos, 1 | 2 | 4, "sin el tubo de stdin el ayudante no se entera de que AGS ha muerto")
  assert.deepEqual([texturas.length, texturas[0], gc], [15, "4x2/16", 1])
  parar()
  assert.equal(matado, 1)
})

test("sin ayudante, o si muere sin dar nada, avisa de que no hay vista", () => {
  trozos = [0]
  iniciarVistaEnVivo("1", 4, 2, [0, 0, 0, 0], eventos)
  fallaLanzar = true
  iniciarVistaEnVivo("1", 4, 2, [0, 0, 0, 0], eventos)()
  assert.deepEqual(texturas, ["no", "no"])
})

test("sin awww instalado la miniatura se queda sin fondo, no sin vista previa", async () => {
  sinAwww = true
  try {
    const cancelar = cargarFondoMiniatura("eDP-9", 1, 1, () => {})
    await turno()
    cancelar()
    assert.deepEqual(leidas, [])
  } finally {
    sinAwww = false
  }
})
