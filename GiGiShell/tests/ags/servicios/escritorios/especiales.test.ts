// Escritorios especiales (scratchpad) y el fichero del escritorio ancla que escribe Lua.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { simular } from "../energia/_falsos.ts"
import { esEscritorioEspecial, nombreEspecialEscritorio } from "../../../../ags/servicios/escritorios/especiales.ts"

let interpretar: (contenido: string) => number
let ruta = ""
simular({
  "gi://GLib": { default: { get_user_runtime_dir: () => "/falso/run" } },
  "../sistema/fuenteArchivoJson": {
    crearFuenteArchivoJson: (o: any) => { interpretar = o.interpretar; ruta = o.ruta; return o.vacio },
  },
})
await import("../../../../ags/servicios/escritorios/ancla.ts")

test("especial es cualquier id negativo y solo se aceptan nombres inocuos", () => {
  assert.equal(esEscritorioEspecial(-98), true)
  assert.equal(esEscritorioEspecial(1), false)
  assert.equal(nombreEspecialEscritorio("special:magia-2"), "magia-2")
  for (const malo of ["magia", "special:", "special:a b", "special:a'b", "special:a;b"]) {
    assert.equal(nombreEspecialEscritorio(malo), null, malo)
  }
})

test("el ancla se lee como lo escribe ancla-escritorio.lua", () => {
  const lua = readFileSync(new URL("../../../../hypr/gigishell/ancla-escritorio.lua", import.meta.url), "utf8")
  assert.ok(lua.includes('f:write(("%d %d\\n"):format(ancla or 0, vuelta or 0))'), "cambió el formato en Lua")
  assert.ok(lua.includes(ruta.split("/").pop()!), "Lua ya no usa ese nombre de fichero")
  assert.equal(interpretar("3 1\n"), 3)
  for (const roto of ["", "0 4\n", "x 3", "-2 1"]) assert.equal(interpretar(roto), 0, roto)
})
