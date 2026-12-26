import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { simular, createState } from "../energia/_falsos.ts"

const [tema, setTema] = createState("negro")
const hojas: string[] = []
const puestos: unknown[] = []
let display: object | null = null
simular({
  "gi://Gdk": { default: { Display: { get_default: () => display } } },
  "ags/gtk4": {
    Gtk: {
      STYLE_PROVIDER_PRIORITY_USER: 800,
      StyleContext: { add_provider_for_display: (...a: unknown[]) => puestos.push(a) },
      CssProvider: class { connect() {} load_from_string(css: string) { hojas.push(css) } },
    },
  },
  "../../modulos/ajustes/preferences": { fondoShell: tema },
})
const { rgbFondoShell, initFondoShellVar } = await import("../../../../ags/servicios/apariencia/fondoShellVar.ts")

test("contrato con _colores.scss: el mismo color por tema, y lo desconocido es negro", () => {
  const scss = readFileSync(new URL("../../../../ags/estilos/_colores.scss", import.meta.url), "utf8")
  const color = (v: string) => scss.match(new RegExp(`^\\$${v}:\\s*rgba?\\((\\d+), (\\d+), (\\d+)\\)`, "m"))!.slice(1, 4).map(Number)
  assert.deepEqual([...rgbFondoShell("grafito")], color("bg-shell-grafito"))
  assert.deepEqual([...rgbFondoShell("gris")], color("bg-shell-gris"))
  assert.deepEqual([...rgbFondoShell("negro")], color("bg-bar"))
  assert.deepEqual([...rgbFondoShell("inventado")], color("bg-bar"))
})

test("publica --bg-shell del tema elegido, lo sigue al cambiar y «negro» la retira", async () => {
  // Proceso sin pantalla: no hace nada ni lanza.
  initFondoShellVar()
  assert.equal(puestos.length, 0)

  display = {}
  const { initFondoShellVar: init } = await import("../../../../ags/servicios/apariencia/fondoShellVar.ts?con-pantalla")
  init()
  init()
  assert.equal(puestos.length, 1, "un solo CssProvider")
  for (const t of ["grafito", "gris", "negro", "inventado"]) setTema(t)
  assert.deepEqual(hojas, ["", ":root { --bg-shell: rgb(24, 24, 32); }", ":root { --bg-shell: rgb(32, 32, 32); }", "", ""])
})
