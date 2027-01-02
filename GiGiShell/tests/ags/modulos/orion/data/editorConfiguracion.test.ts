import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { ejecutados, execAsync, simular } from "../../../servicios/energia/_falsos.ts"

let ruta: string | null = "/falso/config/editor.conf"
let fallaAlLanzar = false
simular({
  "ags/process": { execAsync: (argv: string[]) => {
    if (fallaAlLanzar) throw new Error("no se pudo lanzar el editor")
    return execAsync(argv)
  } },
  "./configuracionApps": { localizarConfiguracionApp: () => ruta },
  "../../../utilidades/prioridadNormal": {
    prioridadNormal: (argv: string[]) => ["nice", "-n", "6", ...argv],
  },
})
const { editarConfiguracionApp } = await import("../../../../../ags/modulos/orion/data/editorConfiguracion.ts")

beforeEach(() => {
  ejecutados.length = 0
  ruta = "/falso/config/editor.conf"
  fallaAlLanzar = false
})

test("abre la configuración localizada con la prioridad normalizada", async () => {
  await editarConfiguracionApp("editor --nuevo", "a.desktop", "editor")
  assert.deepEqual(ejecutados, [["nice", "-n", "6", "xdg-open", "/falso/config/editor.conf"]])
})

test("si no hay configuración, pasa el nombre como argumento y no lo interpola en el script", async () => {
  ruta = null
  await editarConfiguracionApp("editor", "a.desktop", "editor $(touch /tmp/no-ejecutar)")
  assert.deepEqual(ejecutados, [[
    "nice", "-n", "6", "kitty", "--", "bash", "-c",
    'printf "No config para %s\\n" "$1"; sleep 3', "bash", "editor $(touch /tmp/no-ejecutar)",
  ]])
})

test("si falta el binario, el fallo síncrono queda contenido en el adaptador", async () => {
  fallaAlLanzar = true
  let apertura!: Promise<void>
  assert.doesNotThrow(() => { apertura = editarConfiguracionApp("editor", "a.desktop", "editor") })
  await assert.doesNotReject(apertura)
})
