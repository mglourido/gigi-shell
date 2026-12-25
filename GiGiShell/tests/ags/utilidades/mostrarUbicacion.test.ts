import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { GLib, ejecutados, execAsync, simular } from "../servicios/energia/_falsos.ts"

let ficheroExiste = true
simular({
  "gi://GLib": { default: {
    ...GLib, FileTest: { EXISTS: 1, IS_DIR: 2 },
    file_test: (_r: string, t: number) => t === 2 || ficheroExiste,
    find_program_in_path: () => "/falso/dolphin",
  } },
  "ags/process": { execAsync },
})
const { mostrarUbicacion } = await import("../../../ags/utilidades/mostrarUbicacion.ts")

test("un nombre de fichero con comillas o $() llega literal al shell", () => {
  const ruta = `/falso/o'clock $(id) "x";.txt`
  mostrarUbicacion(ruta)
  const orden = ejecutados.at(-1)![1]
  assert.match(orden, /^dolphin --select /)
  const visto = execFileSync("sh", ["-c", `printf %s ${orden.slice("dolphin --select ".length)}`], { encoding: "utf8" })
  assert.equal(visto, ruta)
})

test("sin el fichero se abre la carpeta", () => {
  ficheroExiste = false
  mostrarUbicacion("/falso/carpeta/borrado.txt")
  assert.deepEqual(ejecutados.at(-1), ["xdg-open", "/falso/carpeta"])
})
