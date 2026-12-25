// La parte con efectos de la vista de escritorios: plazo del segundo toque, salida del submap de
// Hyprland y recuperación si falla al abrir (con el submap puesto no responden los atajos).
import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, simular } from "../../servicios/energia/_falsos.ts"

const [suspensionFalsaActiva, suspender] = createState(false)
let fallar = false
simular({
  ags: { createState },
  "ags/process": { execAsync },
  "../../estado/shell": { closeAllPanels: () => { if (fallar) throw new Error("x") }, setCalendarVisible: () => {} },
  "../../servicios/energia/suspensionFalsa": { suspensionFalsaActiva },
})
mock.timers.enable({ apis: ["setTimeout"] })
const e = await import("../../../../ags/modulos/vista-escritorios/estado.ts")
const salidas = () => ejecutados.filter((a) => a.at(-1) === "hl.dsp.submap('reset')").length
const visible = () => e.vistaEscritoriosVisible.get()

test("un toque se cierra solo a los 250 ms y sale del submap", () => {
  e.avisarVistaEscritorios("tab")
  e.avisarVistaEscritorios("soltarTab")
  mock.timers.tick(249)
  assert.equal(visible(), true)
  mock.timers.tick(1)
  assert.deepEqual([visible(), salidas()], [false, 1])
})

test("el segundo toque lo fija y cancela el plazo", () => {
  for (const ev of ["tab", "soltarTab", "tab"] as const) e.avisarVistaEscritorios(ev)
  mock.timers.tick(1000)
  assert.deepEqual([visible(), e.vistaEscritoriosFijada()], [true, true])
  e.cerrarVistaEscritorios()
  assert.deepEqual([visible(), e.vistaEscritoriosFijada()], [false, false])
})

test("en suspensión falsa no se abre, pero sale del submap", () => {
  const antes = salidas()
  suspender(true)
  e.avisarVistaEscritorios("tab")
  assert.deepEqual([visible(), salidas()], [false, antes + 1])
  suspender(false)
})

test("si falla al abrir vuelve a cerrado y la siguiente vez abre", () => {
  console.error = () => {}
  const antes = salidas()
  fallar = true
  e.avisarVistaEscritorios("tab")
  assert.deepEqual([visible(), salidas()], [false, antes + 1])
  fallar = false
  e.avisarVistaEscritorios("tab")
  assert.equal(visible(), true)
})
