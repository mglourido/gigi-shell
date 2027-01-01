// El índice de ficheros con el `find` REAL sobre una carpeta de casa inventada: cambios en
// findutils o en el script se verían como resultados de menos (o entradas que debían podarse).
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { accessSync, chmodSync, constants, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { simular, createState } from "../../../servicios/energia/_falsos.ts"

const casa = mkdtempSync(join(tmpdir(), "orion-casa-"))
after(() => rmSync(casa, { recursive: true, force: true }))
const crear = (ruta: string, modo = 0o644) => {
  const abs = join(casa, ruta)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, "")
  chmodSync(abs, modo)
  return abs
}
const prueba = (p: string, f: () => unknown) => { try { return !!f() } catch { return false } }

const [rutas, ponerRutas] = createState<string[]>([])
const programas = new Map<string, string>()
const lanzados: string[] = []

simular({
  "gi://GLib": { default: {
    FileTest: { IS_DIR: "dir", IS_EXECUTABLE: "x", EXISTS: "e" },
    get_home_dir: () => casa,
    UserDirectory: { DIRECTORY_DOCUMENTS: "documents", DIRECTORY_DOWNLOAD: "download" },
    get_user_special_dir: (dir: string) => dir === "download" ? join(casa, "Bajadas XDG") : casa,
    path_is_absolute: isAbsolute,
    canonicalize_filename: (ruta: string) => resolve(ruta),
    file_test: (r: string, t: string) => prueba(r, () =>
      t === "dir" ? statSync(r).isDirectory() : t === "x" ? (accessSync(r, constants.X_OK), true) : existsSync(r)),
    find_program_in_path: (p: string) => programas.get(p) ?? null,
    getenv: (n: string) => n === "WAYLAND_DISPLAY" ? "wayland-falso" : null,
  } },
  "ags/process": { execAsync: (a: string[]) => new Promise((ok, mal) =>
    execFile(a[0], a.slice(1), (e, salida) => e ? mal(e) : ok(salida))) },
  "../../ajustes/preferences": {
    orionRutasEjecutables: rutas, orionComandosArchivo: createState([{ ext: "c", comando: "gcc", terminal: false }])[0],
  },
  "./launch": { launchApp: (c: string) => lanzados.push(c) },
  "./uninstall": { esperarOrionOculto: async () => {} },
  "../../../utilidades/mostrarUbicacion": { mostrarUbicacion: () => {} },
})
const E = await import("../../../../../ags/modulos/orion/data/ejecutables.ts")

const escaneado = async (ext: string | null) => {
  const fin = new Promise<void>(ok => {
    const baja = E.alActualizarEjecutables(x => { if (x === ext) { baja(); ok() } })
  })
  E.ejecutablesIndexados(ext)
  await fin
  return E.ejecutablesIndexados(ext).map(f => f.ruta.slice(casa.length + 1)).sort()
}

crear("suelto.sh")
crear("sub/fuera-de-profundidad.sh")
crear("Descargas/con 'comillas' y $(x).SH", 0o755)
crear("Descargas/a/b/c/hondo.sh")
crear("Bajadas XDG/anidada/personal.sh")
crear("Descargas/a/b/c/d/demasiado.sh")
for (const podado of [".oculta", "node_modules", "venv", "__pycache__"]) crear(`Descargas/${podado}/no.sh`)
crear("Descargas/.oculto.sh")

test("incluye Descargas XDG, conserva las históricas y deja HOME a un nivel", async () => {
  assert.deepEqual(await escaneado("sh"),
    ["Bajadas XDG/anidada/personal.sh", "Descargas/a/b/c/hondo.sh", "Descargas/con 'comillas' y $(x).SH", "suelto.sh"])
  assert.equal(E.ejecutablesIndexados("sh").find(f => f.ruta.endsWith(".SH"))!.ejecutable, true)
})

test("una carpeta oculta añadida a propósito sí se escanea, sin repetir ficheros", async () => {
  crear(".local/bin/herramienta", 0o755)
  ponerRutas(["~/.local/bin", "~/Descargas/a", "~/no-existe"])
  const todos = await escaneado(null)
  assert.ok(todos.includes(".local/bin/herramienta"))
  assert.equal(todos.filter(r => r.endsWith("hondo.sh")).length, 1)
})

test("qué se ejecuta, qué se abre y con qué comando", () => {
  const binario = crear("binario", 0o755)
  assert.equal(E.seEjecuta(binario), true)
  assert.equal(E.seEjecuta(crear("nota")), false)
  assert.equal(E.seEjecuta("/x/a.py"), true)
  assert.equal(E.seEjecuta("/x/a.c"), true, "con regla del usuario")
  assert.equal(E.seEjecuta("/x/a.pdf"), false)
  E.lanzarEjecutable(binario)
  assert.equal(lanzados.pop(), `cd '${casa}' && exec '${binario}'`)
})

test("como root: vacío no abre polkit; el resto va envuelto con la pantalla actual", async () => {
  await E.lanzarComoRoot("  ")
  assert.equal(lanzados.length, 0)
  await E.lanzarComoRoot(E.execDeApp("editor %F"))
  assert.equal(lanzados.pop(), "pkexec env 'WAYLAND_DISPLAY=wayland-falso' sh -c 'editor'")
})

test("mostrar ubicación: el binario si se sabe cuál es, si no el .desktop, si no nada", () => {
  const binario = crear("bin/visor", 0o755)
  const desktop = crear("apps/visor.desktop")
  programas.set("visor", binario)
  assert.equal(E.ubicacionDeApp("visor %U", desktop), binario)
  assert.equal(E.ubicacionDeApp("flatpak run org.ejemplo.Visor", desktop), desktop)
  assert.equal(E.ubicacionDeApp("/no/existe", desktop), desktop)
  assert.equal(E.ubicacionDeApp("desconocido", ""), null)
})
