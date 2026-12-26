// Navegación de carpetas de Orion: listado asíncrono con caché, errores de permisos, renombrar y
// papelera.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, GLib, simular, turno } from "../../../servicios/energia/_falsos.ts"

class GError { codigo: string; message: string
  constructor(codigo: string, mensaje = codigo) { this.codigo = codigo; this.message = mensaje }
  matches(_d: unknown, c: string) { return c === this.codigo } }
type Entrada = [string, "dir" | "fich", number?]
const carpetas = new Map<string, Entrada[] | GError | Error>()
const acciones: string[] = []
const existentes = new Set<string>()
let lecturas = 0, falloPapelera = false
let permisos: Record<string, boolean> | null = null
const lanzados: string[] = []
const fichero = (ruta: string): any => ({
  get_path: () => ruta,
  get_child: (n: string) => fichero(`${ruta}/${n}`),
  query_exists: () => existentes.has(ruta),
  move: (d: any, flags: string) => acciones.push(`mover ${ruta} ${d.get_path()} ${flags}`),
  trash_async: (_p: number, _c: unknown, cb: any) => cb(null, {}),
  trash_finish: () => { if (falloPapelera) throw new Error("sin papelera"); acciones.push(`papelera ${ruta}`) },
  query_info: () => { if (!permisos) throw new Error("no"); return { get_attribute_boolean: (a: string) => permisos![a.split("-").pop()!] } },
  enumerate_children_async: (...a: any[]) => { lecturas++; a.at(-1)(null, {}) },
  enumerate_children_finish: () => {
    const c = carpetas.get(ruta) ?? new GError("no-encontrado")
    if (!Array.isArray(c)) throw c
    let i = 0
    return {
      next_files_async: (n: number, _p: number, _c: unknown, cb: any) => cb(null, c.slice(i, (i += n)).map(([nombre, tipo, modo = 0o644]) => ({
        get_name: () => nombre, get_file_type: () => tipo, get_attribute_uint32: () => modo, get_attribute_uint64: () => 7,
      }))),
      next_files_finish: (r: unknown) => r, close: () => {},
    }
  },
})
simular({
  "gi://GLib": { default: { ...GLib, Error: GError, PRIORITY_DEFAULT: 0 } },
  "gi://Gio": { default: {
    File: { new_for_path: fichero }, FileType: { DIRECTORY: "dir" }, FileQueryInfoFlags: { NONE: 0, NOFOLLOW_SYMLINKS: 1 },
    FileCopyFlags: { NOFOLLOW_SYMLINKS: "sin-seguir" },
    IOErrorEnum: { PERMISSION_DENIED: "denegado", NOT_FOUND: "no-encontrado", NOT_DIRECTORY: "no-carpeta" },
  } },
  "ags/process": { execAsync }, "./launch": { launchApp: (c: string) => lanzados.push(c) },
})
const m = await import("../../../../../ags/modulos/orion/data/rutas.ts")
let ahora = 1_000_000
Date.now = () => ahora
const avisos: string[] = []
m.alActualizarRutas(() => { throw new Error("un oyente roto no calla a los demás") })
m.alActualizarRutas((c) => avisos.push(c))
const leer = async (c: string) => { m.listarCarpeta(c); for (let i = 0; i < 6; i++) await turno(); return m.listarCarpeta(c) as any }
beforeEach(() => { avisos.length = 0; acciones.length = 0; lecturas = 0 })

test("primero «cargando», luego las entradas; solo avisa si cambian", async () => {
  carpetas.set("/c", [["sub", "dir", 0o755], ["a.txt", "fich"], ["run", "fich", 0o100]])
  assert.deepEqual(m.listarCarpeta("/c"), { estado: "cargando" })
  const r = await leer("/c")
  assert.deepEqual([r.estado, r.truncado], ["ok", false])
  assert.deepEqual(r.entradas.map((e: any) => [e.nombre, e.carpeta, e.ejecutable, e.mtime]),
    [["sub", true, true, 7], ["a.txt", false, false, 7], ["run", false, true, 7]])
  assert.deepEqual([avisos, lecturas], [["/c"], 1])
  ahora += 1000
  await leer("/c")
  assert.equal(lecturas, 1, "dentro de la vigencia no relee")
  ahora += 3000
  await leer("/c")
  assert.deepEqual([lecturas, avisos.length], [2, 1], "igual: relee pero no avisa")
  carpetas.set("/c", [["otra", "fich"]])
  ahora += 3000
  await leer("/c")
  assert.equal(avisos.length, 2)
})

test("errores: sin permiso, no existe y el resto con su mensaje", async () => {
  carpetas.set("/p", new GError("denegado")); carpetas.set("/f", new GError("no-carpeta"))
  carpetas.set("/r", new GError("otro", "se rompió")); carpetas.set("/x", new Error("raro"))
  assert.deepEqual(await leer("/p"), { estado: "sin-permiso" })
  assert.deepEqual(await leer("/f"), { estado: "no-existe" })
  assert.deepEqual(await leer("/nada"), { estado: "no-existe" })
  assert.deepEqual(await leer("/r"), { estado: "error", mensaje: "se rompió" })
  assert.deepEqual(await leer("/x"), { estado: "error", mensaje: "Error: raro" })
})

test("una carpeta enorme se trunca a 5000 y la caché no crece sin fin", async () => {
  carpetas.set("/g", Array.from({ length: 5300 }, (_, i) => [`f${i}`, "fich"] as Entrada))
  m.listarCarpeta("/g")
  for (let i = 0; i < 100; i++) await turno()
  const r = m.listarCarpeta("/g") as any
  assert.deepEqual([r.entradas.length, r.truncado], [5000, true])
  for (let i = 0; i < 32; i++) m.listarCarpeta(`/llena${i}`)
  assert.deepEqual(m.listarCarpeta("/g"), { estado: "cargando" })
})

test("renombrar no pisa, no sigue enlaces e invalida la caché", async () => {
  carpetas.set("/d", [])
  await leer("/d")
  existentes.add("/d/ya")
  assert.throws(() => m.renombrarRuta("/d/a", "ya"), /Ya existe/)
  assert.deepEqual(acciones, [])
  assert.equal(m.renombrarRuta("/d/a", "b"), "/d/b")
  assert.deepEqual(acciones, ["mover /d/a /d/b sin-seguir"])
  assert.deepEqual(m.listarCarpeta("/d"), { estado: "cargando" })
})

test("papelera: nunca borra; el fallo llega a quien llama", async () => {
  await m.moverAPapelera("/d/a")
  assert.deepEqual(acciones, ["papelera /d/a"])
  falloPapelera = true
  await assert.rejects(m.moverAPapelera("/d/b"), /sin papelera/)
})

test("permisos: ni la raíz ni la casa se tocan", () => {
  permisos = { rename: true, trash: false }
  assert.deepEqual(m.permisosDe("/d/a"), { renombrar: true, papelera: false })
  for (const r of ["/", "/falso/casa"]) assert.deepEqual(m.permisosDe(r), { renombrar: false, papelera: false })
  permisos = null
  assert.deepEqual(m.permisosDe("/d/a"), { renombrar: false, papelera: false })
})

test("abrir, avisar y escribir la carpeta en el buscador respetando la tilde", () => {
  m.abrirEnExplorador("/con espacio/y'comilla")
  assert.deepEqual(lanzados, ["xdg-open '/con espacio/y'\\''comilla'"])
  ejecutados.length = 0
  m.avisarError("T", "D")
  assert.deepEqual(ejecutados, [["notify-send", "-a", "Orion", "-u", "normal", "T", "D"]])
  let texto = "~/x"
  m.entrarEnCarpeta("/falso/casa/sin-buscador")
  m.registrarBuscador({ leer: () => texto, escribir: (t) => { texto = t } })
  m.entrarEnCarpeta("/falso/casa/docs")
  assert.equal(texto, "~/docs/")
  texto = "/x"
  m.entrarEnCarpeta("/falso/casa/docs")
  assert.equal(texto, "/falso/casa/docs/")
})
