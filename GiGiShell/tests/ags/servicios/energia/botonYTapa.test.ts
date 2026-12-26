// El botón de encendido y la tapa los ejecuta Hyprland; el shell guarda la elección y comprueba
// quién manda de verdad. Si logind o el inhibidor cambian, el ajuste queda tapado sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular, sistema, turno } from "./_falsos.ts"

let tapas = ["LID0"]
simular({
  "gi://GLib": { default: { ...GLib, Dir: { open: () => {
    if (!tapas) throw new Error("no existe")
    let i = 0
    return { read_name: () => tapas[i++] ?? null, close: () => {} }
  } } } },
  ags: { createState },
  "ags/process": { execAsync },
})
const b = await import("../../../../ags/servicios/energia/botonEncendido.ts")
const t = await import("../../../../ags/servicios/energia/tapaPortatil.ts")

test("las acciones que entiende Lua, y la de fábrica para cualquier otra cosa", () => {
  assert.deepEqual([...b.ACCIONES_BOTON_ENCENDIDO], ["apagar", "suspender", "hibernar", "bloquear",
    "pantalla", "menu", "cerrarSesion", "reiniciar", "nada"])
  assert.deepEqual([...t.ACCIONES_TAPA], ["suspender", "suspensionFalsa", "hibernar", "bloquear",
    "pantalla", "apagar", "nada"])
  for (const v of [undefined, 3, "", "poweroff"]) {
    assert.equal(b.normalizarAccionBotonEncendido(v), "apagar")
    assert.equal(t.normalizarAccionTapa(v), "suspender")
  }
  assert.equal(b.normalizarAccionBotonEncendido("menu"), "menu")
  assert.equal(t.normalizarAccionTapa("menu"), "suspender")
})

test("hay tapa solo si el núcleo publica el interruptor", async () => {
  assert.equal(t.hayTapa, true)
  for (const [i, caso] of [[], null].entries()) {
    tapas = caso as any
    const otro = await import(`../../../../ags/servicios/energia/tapaPortatil.ts?${i}`)
    assert.equal(otro.hayTapa, false)
  }
})

test("botón: cedido solo si logind contesta ignore; sin respuesta no se sabe", async () => {
  b.comprobarBotonEncendido()
  assert.deepEqual(ejecutados, [], "sin busctl no se pregunta")
  assert.equal(b.teclaCedidaAHyprland.get(), null)
  sistema.programas.add("busctl")
  for (const [salida, esperado] of [['s "ignore"\n', true], ['s "poweroff"\n', false]] as const) {
    sistema.responder = () => salida
    b.comprobarBotonEncendido(); await turno()
    assert.equal(b.teclaCedidaAHyprland.get(), esperado)
  }
  assert.deepEqual(ejecutados.at(-1), ["busctl", "--system", "get-property", "org.freedesktop.login1",
    "/org/freedesktop/login1", "org.freedesktop.login1.Manager", "HandlePowerKey"])
  sistema.responder = () => { throw new Error("sin bus") }
  b.comprobarBotonEncendido(); await turno()
  assert.equal(b.teclaCedidaAHyprland.get(), null)
})

test("tapa: cedida solo con el inhibidor de la tapa de GiGiShell", async () => {
  ejecutados.length = 0
  t.comprobarTapa()
  assert.deepEqual(ejecutados, [])
  sistema.programas.add("systemd-inhibit")
  const casos = [
    ["GiGiShell 1000 u 1 sh handle-lid-switch tapa block\nOtro 0 r 2 x sleep y delay\n", true],
    ["Otro 1000 u 1 sh handle-lid-switch tapa block\nGiGiShell 1 u 2 x sleep y block\n", false],
    ["", false],
  ] as const
  for (const [salida, esperado] of casos) {
    sistema.responder = () => salida
    t.comprobarTapa(); await turno()
    assert.equal(t.tapaCedidaAHyprland.get(), esperado, salida)
  }
  assert.deepEqual(ejecutados[0], ["systemd-inhibit", "--list", "--no-legend", "--no-pager"])
  sistema.responder = () => { throw new Error("sin logind") }
  t.comprobarTapa(); await turno()
  assert.equal(t.tapaCedidaAHyprland.get(), null)
})
