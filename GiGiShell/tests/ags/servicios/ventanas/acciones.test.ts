// Las órdenes que se mandan a Hyprland sobre una ventana. El config es Lua: un cambio en la forma
// de `hl.dsp.…` o en el formato de la dirección deja los botones sin hacer nada y sin error.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let escritorio: number | null = 4
const clientes = [{ address: "abc", fullscreen: 2 }]
const hypr = {
  get_clients: () => clientes,
  get_focused_monitor: () => (escritorio === null ? null : { get_active_workspace: () => ({ get_id: () => escritorio }) }),
  get_focused_workspace: () => null,
}
simular({
  "gi://AstalHyprland": { default: { get_default: () => hypr } },
  "ags/process": { execAsync },
})
const a = await import("../../../../ags/servicios/ventanas/acciones.ts")

beforeEach(() => { ejecutados.length = 0; escritorio = 4; sistema.responder = () => "ok" })

test("enfocar y cerrar van dirigidos a la dirección, con o sin 0x", async () => {
  await a.enfocarVentana("abc")
  await a.cerrarVentana("0xabc")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
    ["hyprctl", "dispatch", "hl.dsp.window.close({window='address:0xabc'})"],
  ])
})

test("enfocar una app prueba clase y cae al título si Hyprland no encuentra la clase", async () => {
  sistema.responder = () => "warning: window not found"
  await a.enfocarAplicacionPorNombre("Editor")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='class:(?i)editor'})"],
    ["hyprctl", "dispatch", "hl.dsp.focus({window='title:(?i)editor'})"],
  ])
})

test("el nombre de app externo se filtra antes de construir Lua, y vacío no ejecuta", async () => {
  await a.enfocarAplicacionPorNombre(`a'\"; $(touch malo) \`touch malo\``)
  await a.enfocarAplicacionPorNombre("$()'")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='class:(?i)atouchmalotouchmalo'})"],
  ])
})

test("pantalla completa y maximizar actúan sobre la ventana antes de enfocarla", async () => {
  await a.alternarPantallaCompletaVentana("abc")
  await a.alternarMaximizarVentana("abc")
  const lote = (modo: string) => ["hyprctl", "--batch",
    `dispatch hl.dsp.window.fullscreen({mode='${modo}', action='toggle', window='address:0xabc'}) ; `
    + "dispatch hl.dsp.focus({window='address:0xabc'})"]
  assert.deepEqual(ejecutados, [lote("fullscreen"), lote("maximized")])
})

test("traer aquí mueve al escritorio visible; si no se sabe cuál, solo enfoca", async () => {
  await a.traerVentanaAqui("abc")
  assert.match(ejecutados[0][2], /^dispatch hl\.dsp\.window\.move\(\{workspace=4, window='address:0xabc'\}\) ; /)
  escritorio = null
  await a.traerVentanaAqui("abc")
  assert.deepEqual(ejecutados[1], ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"])
})

test("un hyprctl que falla no rechaza, y el modo se lee del cliente", async () => {
  sistema.responder = () => { throw new Error("sin socket") }
  await a.enfocarVentana("abc")
  await a.alternarPantallaCompletaVentana("abc")
  assert.equal(a.modoPantallaCompleta("0xabc"), 2)
  assert.equal(a.modoPantallaCompleta("zzz"), 0)
})
