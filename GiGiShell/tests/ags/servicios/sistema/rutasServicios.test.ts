// Ficheros de verdad en un directorio temporal: la carpeta de configuración no es ~/.config.
import { after, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { execAsync, simular } from "../energia/_falsos.ts"

const dir = mkdtempSync(join(tmpdir(), "rutas-"))
after(() => rmSync(dir, { recursive: true, force: true }))
const config = join(dir, "mi config")
const json = join(config, "gigishell", "rutas-servicios.json")
let fallaEscritura = false

simular({
  "gi://GLib": { default: {
    PRIORITY_DEFAULT: 0, FileTest: { EXISTS: 0, IS_REGULAR: 1 },
    get_user_config_dir: () => config,
    path_get_dirname: dirname,
    get_system_config_dirs: () => [join(dir, "xdg-vacio"), join(dir, "xdg")],
    file_test: (r: string) => existsSync(r),
    file_get_contents: (r: string) => [true, new Uint8Array(readFileSync(r))],
    file_set_contents: (r: string, t: string | Uint8Array) => {
      if (fallaEscritura) throw new Error("disco lleno")
      writeFileSync(r, t); return true
    },
    mkdir_with_parents: (r: string) => { mkdirSync(r, { recursive: true }); return 0 },
    timeout_add: () => 1,
  } },
  "ags/process": { execAsync },
})
const { rutaGuardada, guardarRuta, estadoRuta } = await import("../../../../ags/servicios/sistema/rutasServicios.ts")
const leer = () => JSON.parse(readFileSync(json, "utf8"))

beforeEach(() => { fallaEscritura = false; rmSync(config, { recursive: true, force: true }) })

test("guarda por servicio, conserva el resto y vacío vuelve a detectar", () => {
  assert.equal(rutaGuardada("sddm"), "")
  assert.equal(guardarRuta("udev", "/opt/u"), true)
  assert.equal(guardarRuta("sddm", " /opt/mi sddm/ "), true)
  assert.deepEqual(leer(), { udev: "/opt/u", sddm: "/opt/mi sddm" })
  assert.equal(rutaGuardada("sddm"), "/opt/mi sddm")
  assert.equal(guardarRuta("sddm", ""), true)
  assert.deepEqual(leer(), { udev: "/opt/u" })
})

test("una ruta relativa o un disco que falla no guardan nada", () => {
  assert.equal(guardarRuta("sddm", "etc/x"), false)
  assert.equal(existsSync(json), false)
  guardarRuta("sddm", "/a")
  fallaEscritura = true
  assert.equal(guardarRuta("sddm", "/b"), false)
  assert.equal(rutaGuardada("sddm"), "/a")
})

test("un cambio hecho por fuera se ve en la siguiente lectura", () => {
  guardarRuta("sddm", "/a")
  writeFileSync(json, '{"sddm":"/b"}')
  assert.equal(rutaGuardada("sddm"), "/b")
})

test("con el JSON roto se detecta, y al guardar queda una copia", () => {
  mkdirSync(join(config, "gigishell"), { recursive: true })
  writeFileSync(json, '{"sddm":')
  assert.equal(rutaGuardada("sddm"), "")
  assert.equal(readFileSync(json, "utf8"), '{"sddm":', "leer no lo toca")
  assert.equal(guardarRuta("sddm", "/a"), true)
  assert.deepEqual(leer(), { sddm: "/a" })
  const copias = join(config, "gigishell", "copias-de-seguridad")
  assert.equal(readFileSync(join(copias, readdirSync(copias)[0]), "utf8"), '{"sddm":')
})

test("el estado dice si el fichero de GiGiShell está en la ruta", () => {
  const sddm = join(dir, "sddm")
  guardarRuta("sddm", sddm)
  assert.deepEqual(estadoRuta("sddm"), { estado: "ausente", fichero: `${sddm}/zz-gigishell.conf` })
  mkdirSync(sddm); writeFileSync(join(sddm, "zz-gigishell.conf"), "")
  assert.deepEqual(estadoRuta("sddm"), { estado: "encontrado", fichero: `${sddm}/zz-gigishell.conf` })

  assert.equal(estadoRuta("kde").estado, "ausente")
  mkdirSync(join(dir, "xdg")); writeFileSync(join(dir, "xdg", "kdeglobals"), "")
  assert.deepEqual(estadoRuta("kde"), { estado: "encontrado", fichero: join(dir, "xdg", "kdeglobals") })
  assert.equal(estadoRuta("sudoers").estado, "sin-comprobar")
})
