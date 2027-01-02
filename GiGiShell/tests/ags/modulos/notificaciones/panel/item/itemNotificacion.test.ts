// Lógica de cada fila del panel: expandir, fondo, acciones y condiciones que la resuelven.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../../servicios/energia/_falsos.ts"

const [notifications, setNotifications] = createState<{ id: number }[]>([{ id: 1 }, { id: 2 }])
const limpiezas: (() => void)[] = []
const pendientes: (() => void)[] = []
const invocadas: [number, string][] = []
const mostradas: string[] = []
const vigiladas: unknown[] = []
const oyentesBateria = new Map<number, () => void>()
let siguienteOyenteBateria = 0
const bateria = {
  isPresent: true,
  charging: false,
  percentage: 0.42,
  state: 4,
  timeToFull: 0,
  timeToEmpty: 0,
  energyRate: 0,
  connect(_senal: string, fn: () => void) { const id = ++siguienteOyenteBateria; oyentesBateria.set(id, fn); return id },
  disconnect(id: number) { oyentesBateria.delete(id) },
}
const conSelector = (leer: any, poner: any) => [Object.assign((f?: (v: any) => unknown) => (f ? { get: () => f(leer.get()) } : leer.get()), leer), poner] as const
simular({
  ags: { createState: <T>(v: T) => conSelector(...(createState(v) as unknown as [any, any])), onCleanup: (f: () => void) => limpiezas.push(f) },
  "ags/gtk4": { Gtk: {} },
  "gi://GLib": { default: { ...GLib, idle_add: (_p: number, f: () => void) => pendientes.push(f) } },
  "../../store": { notifications },
  "gi://AstalNotifd": { default: { get_default: () => ({ get_notification: (id: number) => {
    if (id === 9) throw new Error("daemon caído")
    return id === 1 ? { invoke: (a: string) => invocadas.push([id, a]) } : null
  } }) } },
  "./procesamiento/ubicacionArchivo": { ACCION_MOSTRAR_UBICACION: "gigishell-ubicacion" },
  "../../utilidades/mostrarUbicacion": { mostrarUbicacion: (r: string) => mostradas.push(r) },
  "gi://AstalBattery": { default: { State: { FULLY_CHARGED: 4 }, get_default: () => bateria } },
  "./condiciones/index.ts": { condicion: (n: string) => (n === "x" ? { vigilar: (...a: unknown[]) => (vigiladas.push(a), () => "baja") } : undefined) },
})
const base = "../../../../../../ags/modulos/notificaciones"
const util = await import(`${base}/panel/item/utilidades.ts`)
const estado = await import(`${base}/panel/item/estado.ts`)
const acciones = await import(`${base}/acciones.ts`)
const condiciones = await import(`${base}/rules/conditions.ts`)

test("solo se ofrece expandir lo que no cabe", () => {
  assert.equal(util.necesitaExpansionCuerpo("corto\ndos"), false)
  assert.equal(util.necesitaExpansionCuerpo("a\nb\nc"), true)
  assert.equal(util.necesitaExpansionCuerpo("x".repeat(91)), true)
})

test("color de fondo mezclado con la base, acotado y tolerante", () => {
  assert.equal(util.fondoOpacoDesdeHex("#ff0000", 0), "rgb(8, 8, 12)")
  assert.equal(util.fondoOpacoDesdeHex("#804020", 1), "rgb(128, 64, 32)")
  assert.equal(util.fondoOpacoDesdeHex("rojo", 2), "rgb(255, 255, 255)")
})

test("expandida por notificación; se olvida al desaparecer y recupera el foco", () => {
  const uno = estado.usarExpansionItemNotificacion(1)
  const dos = estado.usarExpansionItemNotificacion(2)
  uno.alternar(); dos.alternar()
  assert.deepEqual([uno.expandida.get(), dos.expandida.get()], [true, true])
  setNotifications([{ id: 2 }])
  assert.deepEqual([uno.expandida.get(), dos.expandida.get()], [false, true])
  dos.alternar()
  assert.equal(dos.expandida.get(), false)
  let focos = 0
  dos.registrarBoton({ grab_focus: () => focos++ } as any)
  dos.restaurarFoco(); pendientes.splice(0).forEach((f) => f())
  assert.equal(focos, 1)
  limpiezas.forEach((f) => f())
  dos.restaurarFoco(); pendientes.splice(0).forEach((f) => f())
  assert.equal(focos, 1, "tras desmontar no queda el botón retenido")
})

test("las acciones van al daemon salvo «mostrar ubicación», que es del shell", () => {
  acciones.invocarAccion({ id: 1 } as any, "abrir")
  acciones.invocarAccion({ id: 3 } as any, "abrir")
  acciones.invocarAccion({ id: 9 } as any, "abrir")
  acciones.invocarAccion({ id: 1, archivo: "/d/f" } as any, "gigishell-ubicacion")
  acciones.invocarAccion({ id: 1 } as any, "gigishell-ubicacion")
  assert.deepEqual([invocadas, mostradas], [[[1, "abrir"]], ["/d/f"]])
})

test("una condición se vigila con sus servicios; una desconocida no existe", () => {
  assert.equal(condiciones.getCondition("nada"), undefined)
  const resolver = () => {}
  assert.equal(condiciones.getCondition("x")!.watch({ id: 1 } as any, resolver)() as unknown, "baja")
  const [notif, fn, servicios] = vigiladas[0] as any[]
  assert.deepEqual([notif, fn === resolver], [{ id: 1 }, true])
  const fuente = servicios.bateria()
  assert.equal(fuente.leerPorcentaje(), 0.42)
  let cambios = 0
  const baja = fuente.observarPorcentaje(() => cambios++)
  oyentesBateria.values().next().value?.()
  assert.equal(cambios, 1)
  baja()
  assert.equal(oyentesBateria.size, 0)
})
