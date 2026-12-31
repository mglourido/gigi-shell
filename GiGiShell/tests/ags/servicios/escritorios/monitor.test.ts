// Qué salida de Hyprland corresponde a cada Gdk.Monitor. Se consulta en cada evento del compositor.
import assert from "node:assert/strict"
import { test } from "node:test"
import { simular } from "../energia/_falsos.ts"

const salidas = [{ name: "DP-1", x: 0, y: 0 }, { name: "HDMI-A-1", x: 2560, y: 0 }]
const hyprland = {
  get_monitor_by_name: (nombre: string) => salidas.find((s) => s.name === nombre) ?? null,
  get_monitors: () => salidas,
}
simular({ "./controlador": { obtenerHyprland: () => hyprland } })
const { resolverMonitorHyprland } = await import("../../../../ags/servicios/escritorios/monitor.ts")

const salidaGdk = (conector: string | null, x = 0) => {
  const monitor = {
    consultas: 0,
    get_connector: () => { monitor.consultas++; return conector },
    get_geometry: () => ({ x, y: 0 }),
  }
  return monitor
}

test("casa por conector y lo pregunta una sola vez por salida", () => {
  const monitor = salidaGdk("HDMI-A-1")
  assert.equal(resolverMonitorHyprland(monitor as any)?.name, "HDMI-A-1")
  assert.equal(resolverMonitorHyprland(monitor as any)?.name, "HDMI-A-1")
  assert.equal(monitor.consultas, 1)
})

test("sin conector, o con uno que Hyprland no conoce, casa por posición", () => {
  assert.equal(resolverMonitorHyprland(salidaGdk(null, 2560) as any)?.name, "HDMI-A-1")
  assert.equal(resolverMonitorHyprland(salidaGdk("DP-9") as any)?.name, "DP-1")
  assert.equal(resolverMonitorHyprland(salidaGdk(null, 99) as any), undefined)
})
