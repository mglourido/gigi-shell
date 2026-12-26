import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, ficheros, simular } from "../energia/_falsos.ts"

const existe = (r: string) => ficheros.has(r) || [...ficheros.keys()].some((f) => f.startsWith(`${r}/`))
const dirs = (r: string) => [...new Set([...ficheros.keys()].filter((f) => f.startsWith(`${r}/`)).map((f) => f.slice(r.length + 1).split("/")[0]))]
ficheros.set("/u/icons/default/index.theme", "[Icon Theme]\nInherits=bucle,Fino\n")
ficheros.set("/u/icons/bucle/index.theme", "Inherits=default\n")
ficheros.set("/s/icons/Fino/manifest.hl", "")
ficheros.set("/s/icons/Fino/cursors/left_ptr", "")
ficheros.set("/u/icons/Ancho/manifest.hl", "")
ficheros.set("/s/icons/Ancho/manifest.hl", "")
ficheros.set("/s/icons/Ancho/cursors/left_ptr", "")
ficheros.set("/s/icons/nombre raro/manifest.hl", "")
simular({
  "gi://GLib": { default: {
    ...GLib, get_user_data_dir: () => "/u", get_home_dir: () => "/h", get_system_data_dirs: () => ["/s"],
    FileTest: { EXISTS: 1, IS_DIR: 2 }, file_test: existe,
    Dir: { open: (r: string) => {
      if (!existe(r)) throw new Error("no existe")
      const nombres = dirs(r)
      return { read_name: () => nombres.shift() ?? null, close: () => {} }
    } },
  } },
})
const c = await import("../../../../ags/servicios/dispositivos/cursores.ts")

test("sigue la herencia hasta un tema con manifest.hl sin quedarse en un ciclo", () => {
  assert.equal(c.resolverTemaHyprcursor("default"), "Fino")
  assert.equal(c.resolverTemaHyprcursor("no-hay"), null)
  assert.equal(c.resolverTemaHyprcursor("../x"), null)
})

test("la lista respeta la precedencia del usuario, sin repetidos ni nombres inválidos", () => {
  assert.deepEqual(c.temasHyprcursorDisponibles(), [
    { nombre: "Ancho", xcursor: false }, { nombre: "Fino", xcursor: true },
  ])
})

test("un tema es de Hyprcursor si trae manifest.hl en alguna ruta de iconos", () => {
  assert.deepEqual(["Fino", "nombre raro", "bucle", "no-hay"].map(c.esTemaHyprcursor), [true, true, false, false])
})
