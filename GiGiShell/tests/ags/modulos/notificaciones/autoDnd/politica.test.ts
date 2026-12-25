import test from "node:test"
import assert from "node:assert/strict"
import {
  appCoincide, permitidaEnCondiciones, type PoliticasSilencio,
} from "../../../../../ags/modulos/notificaciones/autoDnd/politica.ts"
import { condicionesActivas } from "../../../../../ags/modulos/notificaciones/autoDnd/detect.ts"

const politicas: PoliticasSilencio = {
  juego: { modo: "sistema", apps: [] },
  apps: { modo: "apps", apps: ["com.ejemplo.charla"] },
  pantallaCompleta: { modo: "nada", apps: [] },
}
const pasa = (appName: string, activas: (keyof PoliticasSilencio)[], source?: string) =>
  permitidaEnCondiciones({ appName, source }, new Set(activas), politicas)

test("sin condiciones activas no se silencia nada; con varias tienen que permitirlo todas", () => {
  assert.equal(pasa("Editor", []), true)
  assert.equal(pasa("Editor", ["juego"]), false)
  assert.equal(pasa("Charla", ["apps"]), true)
  assert.equal(pasa("Charla", ["apps", "juego"]), false)
  assert.equal(pasa("GiGiShell", ["juego"], "system"), true)
  assert.equal(pasa("Reloj", ["juego"], "alarm"), true)
  assert.equal(pasa("GiGiShell", ["pantallaCompleta"], "system"), false)
})

test("las apps permitidas casan clase con nombre, y una entrada vacía no abre la puerta a todo", () => {
  assert.equal(appCoincide("Zap Zap", ["com.ejemplo.ZapZap"]), true)
  assert.equal(appCoincide("Editor", ["", "  ", "org."]), false)
  assert.equal(appCoincide("", ["editor"]), false)
})

const ventana = (extra: Record<string, unknown>) => ({ class: "visor", fullscreen: 0, workspace: { id: 1 }, ...extra })
const activas = (clientes: unknown[], escritorio: number | null = 1) =>
  [...condicionesActivas(clientes as any, ["visor"], escritorio, (c: any) => c.class === "juego")].sort()

test("cada ventana cuenta por su condición más específica, solo en el escritorio enfocado", () => {
  assert.deepEqual(activas([ventana({ fullscreen: 2 })]), ["apps"])
  assert.deepEqual(activas([ventana({ fullscreen: 1 })]), [])               // maximizada no es pantalla completa
  assert.deepEqual(activas([ventana({ class: "juego", fullscreen: 2 })]), ["juego"])
  assert.deepEqual(activas([ventana({ class: "otra", fullscreen: 2 }), null]), ["pantallaCompleta"])
  assert.deepEqual(activas([ventana({ class: "juego", workspace: { id: 2 } })]), [])
  assert.deepEqual(activas([ventana({ class: "juego", workspace: { id: 2 } })], null), ["juego"])
})
