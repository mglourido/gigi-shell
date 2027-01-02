import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { createState, onCleanup } from "../../../_gtk.ts"
import { simular } from "../../../servicios/energia/_falsos.ts"
import { desmontar } from "../../_dobles.ts"

class Lienzo {
  width = 100
  controllers: any[] = []
  set_hexpand() {}
  set_content_width() {}
  set_content_height() {}
  add_css_class() {}
  set_draw_func() {}
  add_controller(controller: any) { this.controllers.push(controller) }
  get_width() { return this.width }
  queue_draw() {}
  add_tick_callback() { return 1 }
  remove_tick_callback() {}
}
class Gesto {
  button = 0
  handlers = new Map<string, (...args: any[]) => any>()
  set_button(button: number) { this.button = button }
  connect(senal: string, callback: (...args: any[]) => any) { this.handlers.set(senal, callback) }
  emitir(senal: string, ...args: any[]) { return this.handlers.get(senal)?.(this, ...args) }
}
class Movimiento {
  handlers = new Map<string, (...args: any[]) => any>()
  connect(senal: string, callback: (...args: any[]) => any) { this.handlers.set(senal, callback) }
}

simular({
  ags: { createState, onCleanup },
  "ags/gtk4": {
    Gtk: { DrawingArea: Lienzo, GestureDrag: Gesto, EventControllerMotion: Movimiento, Align: { FILL: 1 } },
    Gdk: { BUTTON_PRIMARY: 1 },
  },
  "../../../servicios/multimedia/colorCaratula": { tonosDeAcento: () => ({ acento: [20, 40, 60], ondas: [] }) },
  "../../../servicios/pantalla/fps": { topeFps: (fps: number) => fps },
  "../../../servicios/energia/powerState": { powerSaveActive: createState(false)[0] },
  "../componentes/ondasProgreso": { pintarOndasProgreso: () => {} },
})

const { crearBarraProgreso } = await import("../../../../../ags/modulos/ajustes-rapidos/reproductor/barraProgreso.ts")

afterEach(() => desmontar())

test("el gesto de arrastre previsualiza y busca con límites de 0 a 1", () => {
  const [buscable, ponerBuscable] = createState(true)
  const [arrastre, ponerArrastre] = createState<number | null>(null)
  const acciones: Array<[string, number]> = []
  const progreso = {
    buscable,
    arrastre,
    fraccion: createState(0)[0],
    disponible: createState(false)[0],
    previsualizar: (valor: number) => { acciones.push(["preview", valor]); ponerArrastre(valor) },
    buscar: (valor: number) => { acciones.push(["seek", valor]); ponerArrastre(null) },
  }
  const barra = crearBarraProgreso(progreso as any, createState("#fff")[0], createState(false)[0], createState(false)[0]) as any
  const gesto = barra.controllers.find((c: any) => c instanceof Gesto) as Gesto
  assert.ok(gesto)
  assert.equal(gesto.button, 1)

  gesto.emitir("drag-begin", 25)
  gesto.emitir("drag-update", 25)
  gesto.emitir("drag-end", 200)
  assert.deepEqual(acciones, [["preview", 0.25], ["preview", 0.5], ["seek", 1]])

  ponerBuscable(false)
  gesto.emitir("drag-begin", 50)
  assert.equal(acciones.length, 3, "una posición no buscable no inicia otro arrastre")
})

test("un ancho sin recorrido busca el comienzo y no divide por cero", () => {
  const [arrastre, ponerArrastre] = createState<number | null>(null)
  const buscadas: number[] = []
  const progreso = {
    buscable: createState(true)[0], arrastre, fraccion: createState(0)[0], disponible: createState(false)[0],
    previsualizar: (valor: number) => ponerArrastre(valor),
    buscar: (valor: number) => { buscadas.push(valor); ponerArrastre(null) },
  }
  const barra = crearBarraProgreso(progreso as any, createState("#fff")[0], createState(false)[0], createState(false)[0]) as any
  barra.width = 0
  const gesto = barra.controllers.find((c: any) => c instanceof Gesto) as Gesto
  gesto.emitir("drag-begin", 30)
  gesto.emitir("drag-end", 30)
  assert.deepEqual(buscadas, [0])
})
