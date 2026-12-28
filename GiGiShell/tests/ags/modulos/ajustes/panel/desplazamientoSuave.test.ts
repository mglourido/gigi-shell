// El desplazamiento suave de Ajustes: qué eventos de la rueda anima, cómo reparte el avance entre
// fotogramas y cuándo se cancela. El reloj de fotogramas lo mueve el test.
import assert from "node:assert/strict"
import test from "node:test"
import { simular } from "../../../servicios/energia/_falsos.ts"

const WHEEL = 0, SURFACE = 1
const SHIFT = 1
const NEVER = 2, AUTOMATIC = 1
const DURACION_MS = 160

let preferencia = true
let controlador: any

class Rueda {
  unidad = WHEEL
  estado = 0
  alDesplazar: (c: Rueda, dx: number, dy: number) => boolean = () => false
  constructor() { controlador = this }
  connect(_senal: string, fn: Rueda["alDesplazar"]) { this.alDesplazar = fn }
  get_unit() { return this.unidad }
  get_current_event_state() { return this.estado }
}

simular({
  "ags/gtk4": {
    Gtk: { EventControllerScroll: Rueda, EventControllerScrollFlags: { BOTH_AXES: 3 }, PolicyType: { NEVER, AUTOMATIC } },
    Gdk: { ScrollUnit: { WHEEL, SURFACE }, ModifierType: { SHIFT_MASK: SHIFT } },
  },
  "../preferences": { desplazamientoSuaveAjustes: { get: () => preferencia } },
})

const { conectarDesplazamientoSuave } = await import("../../../../../ags/modulos/ajustes/panel/desplazamientoSuave.ts")

function ajusteDe(superior: number, pagina = 125) {
  return {
    valor: 0,
    get_value() { return this.valor },
    set_value(v: number) { this.valor = Math.max(0, Math.min(superior - pagina, v)) },
    get_lower: () => 0,
    get_upper: () => superior,
    get_page_size: () => pagina,
  }
}

/** Una vista con 875 px de recorrido vertical y 375 horizontal; una muesca avanza 125^(2/3) = 25. */
function montar() {
  preferencia = true
  let ahora = 0
  let siguienteId = 1
  const fotogramas = new Map<number, (w: unknown, reloj: unknown) => boolean>()
  const reloj = { get_frame_time: () => ahora * 1000 }
  const ajustes = { gtk_enable_animations: true }
  const desmapeos: (() => void)[] = []
  const vertical = ajusteDe(1000)
  const horizontal = ajusteDe(500)
  const vista = {
    vscrollbar_policy: AUTOMATIC,
    hscrollbar_policy: AUTOMATIC,
    reloj: reloj as unknown,
    get_settings: () => ajustes,
    get_frame_clock() { return this.reloj },
    get_vadjustment: () => vertical,
    get_hadjustment: () => horizontal,
    add_tick_callback(fn: (w: unknown, reloj: unknown) => boolean) { fotogramas.set(siguienteId, fn); return siguienteId++ },
    remove_tick_callback(id: number) { assert.ok(fotogramas.delete(id), `se quita un fotograma que no existe: ${id}`) },
    add_controller() {},
    connect(senal: string, fn: () => void) { if (senal === "unmap") desmapeos.push(fn) },
  }
  const cancelar = conectarDesplazamientoSuave(vista as any)
  const rueda: Rueda = controlador
  return {
    vista, vertical, horizontal, rueda, cancelar, ajustes,
    desmapear: () => desmapeos.forEach((fn) => fn()),
    girar: (dy: number, dx = 0) => rueda.alDesplazar(rueda, dx, dy),
    pendientes: () => fotogramas.size,
    avanzar(ms: number) {
      ahora += ms
      for (const [id, fn] of [...fotogramas]) if (!fn(vista, reloj)) fotogramas.delete(id)
    },
  }
}

const cerca = (real: number, esperado: number, mensaje?: string) =>
  assert.ok(Math.abs(real - esperado) < 1e-6, `${mensaje ?? "valor"}: ${real}, se esperaba ${esperado}`)

test("una muesca se reparte entre fotogramas con frenado y termina en su destino", () => {
  const v = montar()
  assert.equal(v.girar(1), true)
  assert.equal(v.vertical.valor, 0, "no salta al instante")
  v.avanzar(DURACION_MS / 2)
  cerca(v.vertical.valor, 25 * 0.875, "a mitad de tiempo lleva 7/8 del recorrido")
  assert.equal(v.pendientes(), 1)
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, 25)
  assert.equal(v.pendientes(), 0, "no deja el reloj de fotogramas en marcha")
})

test("otra muesca en el mismo sentido suma al destino; en sentido contrario parte de donde está", () => {
  const v = montar()
  v.girar(1)
  v.avanzar(40)
  v.girar(1)
  assert.equal(v.pendientes(), 1, "solo una animación a la vez")
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, 50)

  v.girar(1)
  v.avanzar(DURACION_MS / 2)
  const aMedias = v.vertical.valor
  v.girar(-1)
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, aMedias - 25)
})

test("no pasa de los extremos, y en el extremo se queda la rueda sin animar nada", () => {
  const v = montar()
  assert.equal(v.girar(-1), true)
  assert.equal(v.pendientes(), 0)
  v.vertical.valor = 870
  v.girar(1)
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, 875)
  assert.equal(v.girar(1), true)
  assert.equal(v.pendientes(), 0)
})

test("insistir contra el extremo no corta la animación que va hacia él", () => {
  const v = montar()
  v.vertical.valor = 860
  v.girar(1)
  v.avanzar(40)
  v.girar(1)
  assert.equal(v.pendientes(), 1)
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, 875)
})

test("mueve el eje horizontal con su rueda o con Mayús", () => {
  const v = montar()
  v.girar(0, 1)
  v.avanzar(DURACION_MS)
  cerca(v.horizontal.valor, 25)
  v.rueda.estado = SHIFT
  v.girar(1)
  v.avanzar(DURACION_MS)
  cerca(v.horizontal.valor, 50)
  assert.equal(v.vertical.valor, 0)
})

const DEJA_PASAR: [string, (v: ReturnType<typeof montar>) => boolean][] = [
  ["el panel táctil", (v) => { v.rueda.unidad = SURFACE; return v.girar(1) }],
  ["la preferencia apagada", (v) => { preferencia = false; return v.girar(1) }],
  ["las animaciones de GTK apagadas", (v) => { v.ajustes.gtk_enable_animations = false; return v.girar(1) }],
  ["un giro en diagonal", (v) => v.girar(1, 1)],
  ["un evento sin desplazamiento", (v) => v.girar(0)],
  ["una vista sin reloj de fotogramas", (v) => { v.vista.reloj = null; return v.girar(1) }],
  ["un eje que no se desplaza", (v) => { v.vista.vscrollbar_policy = NEVER; return v.girar(1) }],
  ["un contenido que cabe entero", (v) => { v.vertical.get_upper = () => 125; return v.girar(1) }],
]
for (const [caso, girar] of DEJA_PASAR) {
  test(`deja la rueda a GTK con ${caso}`, () => {
    const v = montar()
    assert.equal(girar(v), false)
    assert.equal(v.pendientes(), 0)
    assert.equal(v.vertical.valor, 0)
  })
}

const CANCELA: [string, (v: ReturnType<typeof montar>) => void][] = [
  ["ocultar la vista", (v) => v.desmapear()],
  ["la función devuelta (cambio de sección)", (v) => v.cancelar()],
  ["un gesto del panel táctil", (v) => { v.rueda.unidad = SURFACE; v.girar(1) }],
]
for (const [caso, cancelar] of CANCELA) {
  test(`cancela la animación ${caso}`, () => {
    const v = montar()
    v.girar(1)
    v.avanzar(40)
    const donde = v.vertical.valor
    cancelar(v)
    assert.equal(v.pendientes(), 0)
    v.avanzar(DURACION_MS)
    assert.equal(v.vertical.valor, donde)
    v.cancelar()
  })
}

test("la animación se rinde si otro mueve la barra o se apaga la preferencia", () => {
  for (const interrumpir of [
    (v: ReturnType<typeof montar>) => { v.vertical.valor = 300 },
    () => { preferencia = false },
  ]) {
    const v = montar()
    v.girar(1)
    v.avanzar(40)
    interrumpir(v)
    const donde = v.vertical.valor
    v.avanzar(40)
    assert.equal(v.vertical.valor, donde)
    assert.equal(v.pendientes(), 0)
  }
})

test("tras una interrupción, la muesca siguiente parte de la posición real", () => {
  const v = montar()
  v.girar(1)
  v.avanzar(40)
  v.vertical.valor = 300
  v.girar(1)
  v.avanzar(DURACION_MS)
  cerca(v.vertical.valor, 325)
})
