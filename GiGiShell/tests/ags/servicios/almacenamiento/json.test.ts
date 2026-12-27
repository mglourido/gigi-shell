import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, ficheros, relojes, simular, vencer } from "../energia/_falsos.ts"

const modos: [string, number][] = []
let falla = false
let sinDirectorio = false
simular({
  "gi://GLib": { default: {
    ...GLib, file_test: (r: string) => ficheros.has(r), get_user_config_dir: () => "/falso/config",
    build_filenamev: (p: string[]) => p.join("/"),
    Bytes: class { datos: Uint8Array; constructor(d: Uint8Array) { this.datos = d } },
    chmod: (r: string, m: number) => modos.push([r, m]),
  } },
  "gi://Gio": { default: {
    FileCreateFlags: { REPLACE_DESTINATION: 1 },
    File: { new_for_path: (r: string) => sinDirectorio ? (() => { throw new Error("sin permiso") })() : ({
      replace_contents_bytes_async: (b: any, _e: unknown, _bk: unknown, _f: unknown, _c: unknown, cb: (f: unknown, res: unknown) => void) =>
        cb({ replace_contents_finish: () => {
          if (falla) throw new Error("disco lleno")
          ficheros.set(r, new TextDecoder().decode(b.datos))
        } }, null),
    }) },
  } },
})
const j = await import("../../../../ags/servicios/almacenamiento/json.ts")

test("ausente o corrupto: el valor por defecto, sin lanzar", () => {
  ficheros.set("/roto.json", "{ roto")
  for (const ruta of ["/no-esta.json", "/roto.json"]) {
    assert.deepEqual(j.cargarJson(ruta, { a: 1 }, "t"), { a: 1 })
    assert.equal(j.cargarJsonCrudo(ruta, "t"), null)
  }
})

test("un fichero que solo dice null cuenta como vacío: quien lo lee accede a sus claves", () => {
  ficheros.set("/nulo.json", "null")
  assert.deepEqual(j.cargarJson("/nulo.json", { a: 1 }, "t"), { a: 1 })
})

test("guardar avisa solo cuando está en disco, y el modo restrictivo se aplica", () => {
  const avisos: boolean[] = []
  j.saveJsonAsync("/secreto.json", { k: 1 }, "t", 0o600, (ok) => avisos.push(ok))
  assert.deepEqual(modos, [["/secreto.json", 0o600]])
  assert.deepEqual(j.cargarJson("/secreto.json", null, "t"), { k: 1 })
  falla = true
  j.saveJsonAsync("/x.json", {}, "t", undefined, (ok) => avisos.push(ok))
  const ciclo: any = {}; ciclo.yo = ciclo
  j.saveJsonAsync("/x.json", ciclo, "t", undefined, (ok) => avisos.push(ok))
  assert.deepEqual(avisos, [true, false, false])
  falla = false
})

test("el guardado programado agrupa la ráfaga y escribe lo último", () => {
  let texto = ""
  const guardar = j.crearGuardadoJsonProgramado("/titulo.json", "t", 500, () => ({ texto }))
  for (const t of ["h", "ho", "hola"]) { texto = t; guardar() }
  assert.equal(relojes.size, 1)
  assert.equal(ficheros.has("/titulo.json"), false)
  vencer()
  assert.equal(ficheros.get("/titulo.json"), `{"texto":"hola"}`)
})

test("si ni siquiera se puede empezar a escribir, no se da por guardado", () => {
  const avisos: boolean[] = []
  sinDirectorio = true
  j.saveJsonAsync("/y.json", {}, "t", undefined, (ok) => avisos.push(ok))
  sinDirectorio = false
  assert.deepEqual(avisos, [false])
})
