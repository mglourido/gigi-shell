// Resolución del icono de una ventana: tema activo, recurso hicolor/flatpak y, para juegos de
// Steam, cualquier pack instalado. El orden de preferencia es lo que se ve en la barra.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const existentes = new Set<string>()
const tema = new Set<string>()
let entrada: any = null
const directorios: Record<string, string[]> = { "/sis/share/icons": ["hicolor", "Apagado", "Activo"] }
simular({
  "gi://Gdk": { default: { Display: { get_default: () => ({}) } } },
  "ags/gtk4": { Gtk: { IconTheme: { get_for_display: () => ({
    has_icon: (n: string) => tema.has(n), get_theme_name: () => "Activo",
  }) } } },
  "gi://GLib": { default: {
    FileTest: { EXISTS: 1, IS_DIR: 2 },
    get_user_data_dir: () => "/casa/.local/share", get_system_data_dirs: () => ["/sis/share"],
    get_home_dir: () => "/casa",
    build_filenamev: (p: string[]) => p.join("/"),
    path_get_basename: (r: string) => r.split("/").pop(),
    file_test: (r: string, t: number) => (t === 2 ? true : existentes.has(r)),
    Dir: { open: (r: string) => {
      const n = directorios[r]
      if (!n) throw new Error("no existe")
      let i = 0
      return { read_name: () => n[i++] ?? null }
    } },
  } },
  "gi://Gio": { default: { File: { new_for_path: (r: string) => r }, FileIcon: { new: (r: string) => ({ ruta: r }) } } },
  "./entradasEscritorio": {
    obtenerEntradaEscritorio: () => entrada,
    obtenerEntradaEscritorioPorCandidatos: () => entrada,
  },
})
const m = await import("../../../../ags/servicios/aplicaciones/iconos.ts")
const conNombres = (...n: string[]) => ({ get_names: () => n })
const conFichero = (r: string | null) => ({ get_file: () => ({ get_path: () => r }) })
beforeEach(() => { entrada = null; tema.clear(); existentes.clear() })

test("nombre de tema: el de la entrada, el de Steam o la clase", () => {
  entrada = { icono: conNombres("no-esta", "editor") }
  tema.add("editor"); tema.add("claseabc")
  assert.equal(m.obtenerNombreIconoAplicacion({ class: "claseabc" }), "editor")
  entrada = null
  assert.equal(m.obtenerNombreIconoAplicacion({ class: "ClaseABC" }), "claseabc")
  tema.add("steam_icon_42")
  assert.equal(m.obtenerNombreIconoAplicacion({ class: "steam_app_42" }), "steam_icon_42")
  assert.equal(m.obtenerNombreIconoAplicacion({ class: "desconocida" }), null)
  assert.equal(m.nombreIconoDesdeCandidatos(["x", "claseabc"]), "claseabc")
  assert.equal(m.nombreIconoDesdeCandidatos(["x"]), null)
})

test("genérico: wine para .exe y proton, y si no el de ejecutable", () => {
  tema.add("wine"); tema.add("application-default-icon")
  assert.equal(m.obtenerIconoGenericoAplicacion({ class: "juego.exe" }), "wine")
  assert.equal(m.obtenerIconoGenericoAplicacion({ class: "proton-cosa" }), "wine")
  assert.equal(m.obtenerIconoGenericoAplicacion({ class: "otra" }), "application-default-icon")
  tema.clear()
  assert.equal(m.obtenerIconoGenericoAplicacion({ class: "juego.exe" }), "application-x-executable")
})

test("un icono solo sirve si el tema lo tiene o el fichero existe", () => {
  assert.equal(m.esIconoUtilizable(null), false)
  assert.equal(m.esIconoUtilizable(conNombres("a") as any), false)
  tema.add("a")
  assert.equal(m.esIconoUtilizable(conNombres("z", "a") as any), true)
  assert.equal(m.esIconoUtilizable(conFichero("/no") as any), false)
  existentes.add("/si")
  assert.equal(m.esIconoUtilizable(conFichero("/si") as any), true)
})

test("recurso: el fichero de la entrada, o hicolor por nombre, también de flatpak", () => {
  existentes.add("/opt/app.png")
  entrada = { icono: conFichero("/opt/app.png") }
  assert.equal(m.obtenerIconoOriginalAplicacion({}), entrada.icono)
  entrada = { icono: conNombres("pintor") }
  existentes.add("/var/lib/flatpak/exports/share/icons/hicolor/scalable/apps/pintor.svg")
  assert.deepEqual(m.obtenerIconoOriginalAplicacion({}),
    { ruta: "/var/lib/flatpak/exports/share/icons/hicolor/scalable/apps/pintor.svg" })
  entrada = null
  existentes.add("/sis/share/icons/hicolor/48x48/apps/terminal.png")
  assert.deepEqual(m.obtenerIconoOriginalAplicacion({ class: "Terminal" }),
    { ruta: "/sis/share/icons/hicolor/48x48/apps/terminal.png" })
})

test("Steam: busca en packs no activos, con el activo primero; otras apps no", () => {
  existentes.add("/sis/share/icons/Apagado/48/apps/steam_icon_7.svg")
  existentes.add("/sis/share/icons/Activo/apps/48/steam_icon_7.svg")
  existentes.add("/sis/share/icons/Apagado/48/apps/editor.svg")
  assert.deepEqual(m.obtenerIconoOriginalAplicacion({ class: "steam_app_7" }),
    { ruta: "/sis/share/icons/Activo/apps/48/steam_icon_7.svg" })
  assert.equal(m.obtenerIconoOriginalAplicacion({ class: "editor" }), null)
  assert.equal(m.obtenerIconoOriginalAplicacion({ class: "steam_app_8" }), null)
})
