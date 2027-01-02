import assert from "node:assert/strict"
import test from "node:test"
import { GLib, simular } from "../../../servicios/energia/_falsos.ts"

simular({
  "gi://GLib": { default: GLib },
  "ags/process": { execAsync: async () => "" },
})
const { crearAbridorConfiguracionApp } = await import("../../../../../ags/modulos/orion/data/abrirConfiguracionApp.ts")

test("abre la config localizada y el fallback pasa el nombre como argumento de printf", async () => {
  const ejecutados: string[][] = []
  let ruta: string | null = "/config/editor.conf"
  const abrir = crearAbridorConfiguracionApp(
    () => ruta,
    async (argv) => { ejecutados.push(argv); return "" },
  )

  abrir("editor", "org.editor.Editor", "editor")
  ruta = null
  abrir("editor", "org.editor.Editor", "$(no-se-ejecuta)")
  assert.deepEqual(ejecutados, [
    ["xdg-open", "/config/editor.conf"],
    ["kitty", "--", "bash", "-c", 'printf "No config para %s\\n" "$1"; sleep 3', "bash", "$(no-se-ejecuta)"],
  ])
})
