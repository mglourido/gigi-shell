// El flujo de desinstalar con el script y los diálogos falsos: nunca se ejecuta `desinstalar` sin
// que el usuario haya confirmado por algún lado, ni con Orion todavía encima del diálogo.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import {
  simular, GLib, execAsync, ejecutados, sistema, bombear,
} from "../../../servicios/energia/_falsos.ts"

let hayScript = true
let visible = 0
let respuesta = true
const preguntas: any[] = []

simular({
  "gi://GLib": { default: { ...GLib, FileTest: { IS_EXECUTABLE: 1 }, file_test: () => hayScript } },
  "ags/gtk4/app": { default: { get_windows: () => [{ name: "orion", visible: visible-- > 0 }] } },
  "ags/process": { execAsync },
  "../../confirmacion/Confirmacion": {
    pedirConfirmacion: async (p: unknown) => { preguntas.push({ ...(p as object), orionVisible: visible > 0 }); return respuesta },
  },
})
const { desinstalarApp } = await import("../../../../../ags/modulos/orion/data/uninstall.ts")

const APP = { appId: "org.ejemplo.App.desktop", desktopFile: "/falso/App.desktop", execRaw: "app %U", name: "App" }
let deteccion = ""
let salida = "ok"
const verbos = () => ejecutados.map(a => a[0] === "notify-send" ? "aviso" : a[1])
const desinstalar = async () => {
  const p = desinstalarApp(APP)
  await bombear(p)
  return p
}

beforeEach(() => {
  ejecutados.length = preguntas.length = 0
  hayScript = respuesta = true
  visible = 3
  deteccion = '{"confirmar":false}'
  salida = "ok"
  sistema.responder = a => a[1] === "detectar" ? deteccion : salida
})

test("con contraseña de polkit no pregunta dos veces; los argumentos llegan sueltos", async () => {
  assert.equal(await desinstalar(), "ok")
  assert.deepEqual(verbos(), ["detectar", "desinstalar"])
  assert.deepEqual(ejecutados[1].slice(2), [APP.appId, APP.desktopFile, APP.execRaw, APP.name])
  assert.equal(preguntas.length, 0)
})

test("sin contraseña pregunta, ya sin Orion delante, y un «no» no desinstala", async () => {
  deteccion = '{"confirmar":true,"etiqueta":"Flatpak","aviso":"ojo"}'
  respuesta = false
  assert.equal(await desinstalar(), "cancelado")
  assert.deepEqual(verbos(), ["detectar"])
  assert.equal(preguntas[0].orionVisible, false)
  assert.match(preguntas[0].detalle, /^Flatpak\n[\s\S]*\nojo$/)
})

test("si la detección falla o sale basura, se pregunta", async () => {
  for (const basura of ["", "no es json", null]) {
    sistema.responder = a => {
      if (a[1] !== "detectar") return "ok"
      if (basura === null) throw new Error("código 1")
      return basura
    }
    preguntas.length = 0
    await desinstalar()
    assert.equal(preguntas.length, 1, String(basura))
  }
})

test("sin script avisa; si el script revienta, error", async () => {
  hayScript = false
  assert.equal(await desinstalar(), "error")
  assert.deepEqual(verbos(), ["aviso"])
  hayScript = true
  sistema.responder = a => { if (a[1] === "detectar") return deteccion; throw new Error("x") }
  assert.equal(await desinstalar(), "error")
})
