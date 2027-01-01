// Rofi se cierra al pasar a un juego, salvo que se abriera estando en él. Depende de los eventos
// `openlayer`, `closelayer` y `workspacev2` del socket de Hyprland tal como llegan por Astal.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular } from "../energia/_falsos.ts"

let evento: (o: unknown, nombre: string, datos: string) => void
const [clienteJuegoEnFoco, enfocar] = createState<string | null>(null)
const [clientesJuego] = createState([{ workspace: { id: 3 } }, { workspace: null }])

simular({
  "gi://AstalHyprland": { default: { get_default: () => ({ connect: (_s: string, fn: any) => { evento = fn } }) } },
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "./registro": { clienteJuegoEnFoco, clientesJuego },
})
const rofi = await import("../../../../ags/servicios/juegos/cierreRofi.ts")
rofi.initCierreRofiJuego()

const emitir = (nombre: string, datos: string) => evento(null, nombre, datos)
const cierres = () => ejecutados.filter((a) => a.join(" ") === "pkill -x rofi").length

beforeEach(() => { emitir("closelayer", "rofi"); enfocar(null); ejecutados.length = 0 })

test("ir a un escritorio con juego cierra rofi una sola vez", () => {
  emitir("openlayer", "rofi")
  emitir("workspacev2", "2,2")
  assert.equal(cierres(), 0)
  emitir("workspacev2", "3,3")
  emitir("workspacev2", "3,3")
  assert.equal(cierres(), 1)
})

test("un juego que toma el foco sin cambiar de escritorio también", () => {
  emitir("openlayer", "Rofi")
  enfocar("a1")
  assert.equal(cierres(), 1)
})

test("abierto estando en el juego, se respeta", () => {
  enfocar("a1")
  emitir("openlayer", "rofi")
  emitir("workspacev2", "3,3")
  enfocar("b2")
  assert.equal(cierres(), 0)
})

test("otras capas, rofi cerrado y datos rotos no hacen nada", () => {
  emitir("openlayer", "notifications")
  enfocar("a1")
  enfocar(null)
  emitir("workspacev2", "3,3")
  emitir("openlayer", "rofi")
  emitir("workspacev2", "")
  emitir("workspacev2", "nombre,3")
  assert.equal(cierres(), 0)
  assert.equal(rofi.escritorioTieneJuego("3,con,comas"), true)
})
