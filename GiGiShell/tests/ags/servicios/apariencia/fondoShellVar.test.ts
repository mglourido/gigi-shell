import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { simular } from "../energia/_falsos.ts"

simular({
  "gi://Gdk": { default: {} }, "ags/gtk4": { Gtk: {} },
  "../../modulos/ajustes/preferences": { fondoShell: {} },
})
const { rgbFondoShell } = await import("../../../../ags/servicios/apariencia/fondoShellVar.ts")

test("contrato con _colores.scss: el mismo color por tema, y lo desconocido es negro", () => {
  const scss = readFileSync(new URL("../../../../ags/estilos/_colores.scss", import.meta.url), "utf8")
  const color = (v: string) => scss.match(new RegExp(`^\\$${v}:\\s*rgba?\\((\\d+), (\\d+), (\\d+)\\)`, "m"))!.slice(1, 4).map(Number)
  assert.deepEqual([...rgbFondoShell("grafito")], color("bg-shell-grafito"))
  assert.deepEqual([...rgbFondoShell("gris")], color("bg-shell-gris"))
  assert.deepEqual([...rgbFondoShell("negro")], color("bg-bar"))
  assert.deepEqual([...rgbFondoShell("inventado")], color("bg-bar"))
})
