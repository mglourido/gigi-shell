// Ajustes tapa todos los escritorios: debe cerrarse al cambiar de escritorio o de monitor.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const senales: Record<string, any> = {}
let suscripciones = 0
const visibles: boolean[] = []
simular({
  "gi://AstalHyprland": { default: { get_default: () => ({ connect: (n: string, f: any) => { suscripciones++; senales[n] = f } }) } },
  "../../estado/shell": { setSettingsPanelVisible: (v: boolean) => visibles.push(v) },
})
const { iniciarCierreAjustesAlCambiarEscritorio } =
  await import("../../../../ags/servicios/escritorios/cierreAlCambiarEscritorio.ts")

test("cierra con los eventos de escritorio y monitor, no con otros", () => {
  iniciarCierreAjustesAlCambiarEscritorio(); iniciarCierreAjustesAlCambiarEscritorio()
  assert.equal(suscripciones, 2)
  for (const evento of ["openwindow", "activewindow"]) senales.event(null, evento)
  assert.equal(visibles.length, 0)
  for (const evento of ["workspace", "workspacev2", "focusedmon"]) senales.event(null, evento)
  senales["notify::focused-workspace"]()
  assert.deepEqual(visibles, [false, false, false, false])
})
