// El techo de fps del usuario (otro con un juego en foco) y la orden que rearma hypridle: con un
// `hypridle` a pelo arrancaría con los tiempos por defecto.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular } from "../energia/_falsos.ts"

const [fpsAnimaciones, ponerFps] = createState(120)
const [fpsAnimacionesJuego, ponerFpsJuego] = createState(30)
const [clienteJuegoEnFoco, enfocar] = createState<object | null>(null)
simular({
  "gi://GLib": { default: GLib },
  "ags/process": { execAsync },
  "../../modulos/ajustes/preferences": { fpsAnimaciones, fpsAnimacionesJuego },
  "../juegos/registro": { clienteJuegoEnFoco },
})
const { topeFps, suscribirTopeFps } = await import("../../../../ags/servicios/pantalla/fps.ts")
const { reiniciarHypridle } = await import("../../../../ags/servicios/pantalla/reinicioHypridle.ts")

test("el menor entre el tope propio y el techo vigente", () => {
  assert.deepEqual([topeFps(60), topeFps(240)], [60, 120])
  enfocar({})
  assert.deepEqual([topeFps(60), topeFps(15)], [30, 15])
  enfocar(null)
})

test("avisa cuando puede cambiar el techo y se puede dar de baja", () => {
  let avisos = 0
  const baja = suscribirTopeFps(() => avisos++)
  ponerFps(90); ponerFpsJuego(24); enfocar({})
  assert.equal(avisos, 3)
  baja()
  ponerFps(60); enfocar(null)
  assert.equal(avisos, 3)
})

test("hypridle se relanza por su script, desligado de las tuberías de AGS", () => {
  reiniciarHypridle()
  assert.deepEqual(ejecutados, [["bash", "-c",
    'setsid -f "$0" </dev/null >/dev/null 2>&1', "/falso/config/hypr/scripts/hypridle.sh"]])
})
