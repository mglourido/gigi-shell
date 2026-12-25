// El índice de .desktop: cómo se casa la clase de una ventana (o un binario de audio) con su app.
// Alimenta iconos, nombres y la detección de juegos (categorías).
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const app = (id: string, nombre: string, extra: { wm?: string; cat?: string | null; cmd?: string } = {}) => ({
  get_id: () => id,
  get_name: () => nombre,
  get_icon: () => null,
  get_commandline: () => extra.cmd ?? "",
  get_startup_wm_class: () => extra.wm ?? null,
  get_categories: () => extra.cat ?? null,
})
let instaladas = [
  app("org.mozilla.firefox.desktop", "Firefox"),
  app("brave-abcdef-Default.desktop", "Una PWA"),
  app("brave-origin.desktop", "Brave"),
  app("Juego de Steam.desktop", "Un juego", { cmd: "steam steam://rungameid/440", cat: "Game;Action;" }),
  app("editor.desktop", "Editor", { wm: "EditorPro" }),
]
let cambiar: () => void
simular({
  "gi://Gio": {
    default: {
      AppInfo: { get_all: () => instaladas },
      AppInfoMonitor: { get: () => ({ connect: (_s: string, fn: () => void) => { cambiar = fn } }) },
    },
  },
})
const e = await import("../../../../ags/servicios/aplicaciones/entradasEscritorio.ts")
const nombre = (clase: string) => e.obtenerEntradaEscritorio({ class: clase })?.nombre ?? null

test("casa por id, último segmento, StartupWMClass y juego de Steam", () => {
  assert.equal(nombre("firefox"), "Firefox")
  assert.equal(nombre("firefox-developer"), "Firefox") // alias a propósito: cualquier variante
  assert.equal(nombre("org.mozilla.firefox"), "Firefox")
  assert.equal(nombre("editorpro"), "Editor")
  assert.equal(nombre("steam_app_440"), "Un juego")
  assert.deepEqual(e.obtenerEntradaEscritorio({ class: "steam_app_440" })!.categorias, ["game", "action"])
  assert.equal(e.obtenerEntradaEscritorio({ class: "nada", initial_class: "editor" })?.nombre, "Editor")
  assert.equal(nombre(""), null)
  assert.equal(e.obtenerEntradaEscritorio(null), null)
})

test("por prefijo gana la clave más corta con separador, nunca una subcadena", () => {
  const buscar = (c: string) => e.obtenerEntradaEscritorioPorCandidatos([null, c])?.nombre ?? null
  assert.equal(buscar("brave"), "Brave")
  assert.equal(buscar("brav"), null)
  assert.equal(buscar("br"), null)
})

test("instalar o quitar una app invalida el índice y avisa", () => {
  let avisos = 0
  const dejar = e.observarCambiosAplicaciones(() => avisos++)
  instaladas = [app("nueva.desktop", "Nueva")]
  assert.equal(nombre("nueva"), null)
  cambiar()
  assert.equal(nombre("nueva"), "Nueva")
  dejar()
  cambiar()
  assert.equal(avisos, 1)
})
