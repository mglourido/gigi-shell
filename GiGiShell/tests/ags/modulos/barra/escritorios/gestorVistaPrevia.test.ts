// Ciclo de la ventana de vista previa: cada apertura enciende el dibujado en Hyprland y el
// ayudante, y cada cierre los apaga (si no, ese escritorio se seguiría pintando).
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, turno } from "../../../servicios/energia/_falsos.ts"

const caja = (): any => new Proxy({ senales: {} as any }, { get: (t: any, k: string) =>
  k in t ? t[k] : k === "connect" ? (s: string, f: unknown) => { t.senales[s] = f } : () => {} })
let ventana: any
const movimientos: any[] = []
let pendientes: (() => void)[] = []
let esperas: { f: () => void; ms: number }[] = []
globalThis.setTimeout = ((f: () => void, ms: number) => (esperas.push({ f, ms }), esperas.length)) as any
globalThis.clearTimeout = ((i: number) => { delete esperas[i - 1] }) as any
const vivos: string[] = []
const visibilidad: boolean[] = []
simular({
  "gi://Gdk": { default: {} }, "gi://Graphene": { default: { Point: class { x = 0 } } },
  "ags/gtk4": {
    Gtk: {
      Box: class { constructor() { return caja() } }, Label: class { constructor() { return caja() } },
      Picture: class { constructor() { return caja() } }, Overlay: class { constructor() { return caja() } },
      EventControllerMotion: class { constructor() { const c = caja(); movimientos.push(c); return c } },
      Align: {}, ContentFit: {},
    },
    Astal: {
      Window: class { visible = false; izquierda = 0; arriba = 0; hijo: unknown = null; props: any
        constructor(p: any) { this.props = p; ventana = this }
        set_visible(v: boolean) { this.visible = v } get_visible() { return this.visible } set_child(h: unknown) { this.hijo = h }
        set_margin_top(v: number) { this.arriba = v } set_margin_left(v: number) { this.izquierda = v } destroy() {} },
      Layer: {}, Exclusivity: {}, WindowAnchor: {}, Keymode: {},
    },
  },
  "ags/gtk4/app": { default: {} }, "ags/process": { execAsync },
  "../componentes/anclaBarra": { margenBajoBarra: () => ({ get: () => 41, subscribe: () => () => {} }) },
  "../../../servicios/escritorios/areaUtilSalida": { obtenerAreaUtilSalida: () => new Promise((r) => pendientes.push(() => r(null))) },
  "../../../servicios/escritorios/fondoMiniatura": { cargarFondoMiniatura: () => () => vivos.push("fuera fondo") },
  "./vistaEnVivo": { iniciarVistaEnVivo: (n: string) => (vivos.push(`vivo ${n}`), () => vivos.push(`fin ${n}`)) },
})
const { crearGestorVistaPreviaEscritorios } = await import("../../../../../ags/modulos/barra/escritorios/gestorVistaPrevia.ts")
const gestor = crearGestorVistaPreviaEscritorios(
  { get_geometry: () => ({ width: 1000 }), get_connector: () => "eDP-9", get_scale: () => 2 } as any,
  (v) => visibilidad.push(v))
const arranque = [...ejecutados]
const lua = () => ejecutados.flatMap((a) =>
  [...a[2].matchAll(/GiGiShell\.vista_en_vivo\([^)]*\)/g)].map(([orden]) => orden))
const ancla = (x: number): any => ({ get_root: () => ({}), compute_point: () => [true, { x }], get_allocated_width: () => 20 })
const abrir = async () => { pendientes.splice(0).forEach((f) => f()); await turno() }
beforeEach(async () => { gestor.cerrar(); await turno(); ejecutados.length = 0; vivos.length = 0; visibilidad.length = 0; esperas = [] })

test("montar una barra conserva las capturas existentes", () => {
  assert.deepEqual(arranque, [])
  assert.equal(ventana.arriba, 41)
  assert.equal(ventana.props.name, "workspace-preview-eDP-9")
})

test("abre centrada bajo el botón sin salirse; al repetir sobre él, cierra", async () => {
  const boton = ancla(990)
  gestor.mostrar(boton, 4, "4"); await abrir()
  assert.deepEqual([ventana.visible, ventana.izquierda, lua(), vivos], [true, 718, ["GiGiShell.vista_en_vivo(4, true)"], ["vivo 4"]])
  gestor.mostrar(boton, 4, "4")
  assert.equal(ventana.visible, false)
  await turno()
  assert.equal(lua().at(-1), "GiGiShell.vista_en_vivo(4, false)")
  assert.deepEqual(vivos.slice(1), ["fuera fondo", "fin 4"])
  gestor.mostrar(ancla(0), 1, "1"); await abrir()
  assert.equal(ventana.izquierda, 0)
})

test("si se pide otra antes de saber el área, solo se abre la última", async () => {
  gestor.mostrar(ancla(100), 1, "1")
  gestor.mostrar(ancla(200), 2, "2")
  await abrir()
  assert.deepEqual(vivos, ["vivo 2"])
  gestor.mostrar(ancla(300), 3, "3"); gestor.cerrar(); vivos.length = 0
  await abrir()
  assert.deepEqual([vivos, ventana.visible], [[], false])
})

test("salir da un margen para volver antes de cerrar", async () => {
  gestor.mostrar(ancla(100), 5, "5"); await abrir()
  gestor.alSalir()
  assert.equal(esperas.at(-1)!.ms, 250)
  movimientos.at(-1).senales.enter()
  assert.equal(esperas.filter(Boolean).length, 0)
  gestor.alSalir(); esperas.at(-1)!.f()
  assert.deepEqual([ventana.visible, visibilidad], [false, [false, true, false]])
})

test("una apertura fallida libera la captura y permite volver a abrir", async () => {
  const setChild = ventana.set_child
  let fallo = true
  ventana.set_child = function (h: unknown) {
    if (h && fallo) { fallo = false; throw new Error("fallo al montar") }
    return setChild.call(this, h)
  }
  const anterior = console.error
  console.error = () => {}
  try {
    gestor.mostrar(ancla(100), 4, "4"); await abrir()
    assert.equal(ventana.visible, false)
    assert.deepEqual(vivos, ["vivo 4", "fuera fondo", "fin 4"])
    gestor.mostrar(ancla(100), 5, "5"); await abrir()
    assert.equal(ventana.visible, true)
    assert.equal(vivos.at(-1), "vivo 5")
  } finally {
    ventana.set_child = setChild
    console.error = anterior
  }
})

test("eliminado ya no abre", async () => {
  gestor.eliminar()
  gestor.mostrar(ancla(1), 9, "9"); await abrir()
  assert.deepEqual([ventana.visible, vivos], [false, []])
})
