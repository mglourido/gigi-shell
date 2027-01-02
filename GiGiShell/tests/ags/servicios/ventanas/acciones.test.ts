// Las órdenes que se mandan a Hyprland sobre una ventana. El config es Lua: un cambio en la forma
// de `hl.dsp.…` o en el formato de la dirección deja los botones sin hacer nada y sin error.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let escritorio: number | null = 4
let falloAlLanzar = false
const clientes = [{ address: "abc", fullscreen: 2 }]
const hypr = {
  get_clients: () => clientes,
  get_focused_monitor: () => (escritorio === null ? null : { get_active_workspace: () => ({ get_id: () => escritorio }) }),
  get_focused_workspace: () => null,
}
simular({
  "gi://AstalHyprland": { default: { get_default: () => hypr } },
  "ags/process": { execAsync: (argv: string[]) => {
    if (falloAlLanzar) throw new Error("no se pudo lanzar hyprctl")
    return execAsync(argv)
  } },
})
const a = await import("../../../../ags/servicios/ventanas/acciones.ts")

beforeEach(() => {
  ejecutados.length = 0
  escritorio = 4
  falloAlLanzar = false
  clientes.splice(0, clientes.length, { address: "abc", fullscreen: 2 })
  sistema.responder = () => "ok"
})

test("enfocar y cerrar van dirigidos a la dirección, con o sin 0x", async () => {
  await a.enfocarVentana("abc")
  await a.cerrarVentana("0xabc")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
    ["hyprctl", "dispatch", "hl.dsp.window.close({window='address:0xabc'})"],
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

test("activa el escritorio antes de alternar y reenfocar la ventana", async () => {
  await a.alternarModoVentanaEnEscritorio("abc", "fullscreen", 4, "4")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({workspace=4})"],
    ["hyprctl", "dispatch", "hl.dsp.window.fullscreen({mode='fullscreen', action='toggle', window='address:0xabc'})"],
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
  ])
})

test("el juego solo entra en pantalla completa real cuando el modo actual es menor que 2", async () => {
  await a.enfocarJuego("abc", true)
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
  ])

  ejecutados.length = 0
  clientes[0].fullscreen = 1
  await a.enfocarJuego("abc", true)
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
    ["hyprctl", "dispatch", "hl.dsp.window.fullscreen({mode='fullscreen', action='toggle', window='address:0xabc'})"],
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
  ])

  ejecutados.length = 0
  clientes[0].fullscreen = 0
  await a.enfocarJuego("abc", false)
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
  ], "si no se solicita pantalla completa, solo enfoca")

  ejecutados.length = 0
  clientes.length = 0
  await a.enfocarJuego("abc", true)
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xabc'})"],
  ], "si el cliente ya no está en la lista, no intenta alternar el modo")
})

test("el foco por nombre usa argumentos directos y cae de clase a título", async () => {
  sistema.responder = (argv) => argv[2].includes("class:") ? "warning: sin match" : "ok"
  await a.enfocarVentanaDeAplicacion("App$(touch)")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='class:(?i)apptouch'})"],
    ["hyprctl", "dispatch", "hl.dsp.focus({window='title:(?i)apptouch'})"],
  ])
})

test("descarta nombres que se quedan vacíos y no prueba el título tras acertar la clase", async () => {
  await a.enfocarVentanaDeAplicacion("世界")
  assert.deepEqual(ejecutados, [], "no construye un selector vacío")

  await a.enfocarVentanaDeAplicacion("Firefox")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='class:(?i)firefox'})"],
  ])
})

test("escapa puntos del nombre antes de meterlo en el regex Lua de Hyprland", async () => {
  await a.enfocarVentanaDeAplicacion("com.example.App")
  assert.deepEqual(ejecutados, [
    ["hyprctl", "dispatch", "hl.dsp.focus({window='class:(?i)com\\\\.example\\\\.app'})"],
  ])
})

test("el pedido de bandeja usa eval y un fallo síncrono al lanzar no escapa al widget", async () => {
  await a.marcarPedidoDeEnfoqueBandeja()
  assert.deepEqual(ejecutados, [["hyprctl", "eval", "GiGiShell.traer_pedido_bandeja()"]])

  ejecutados.length = 0
  falloAlLanzar = true
  let enfoque!: Promise<unknown>
  assert.doesNotThrow(() => { enfoque = a.enfocarVentana("abc") })
  await assert.doesNotReject(enfoque)
  await assert.doesNotReject(a.marcarPedidoDeEnfoqueBandeja())
  assert.deepEqual(ejecutados, [])
})
