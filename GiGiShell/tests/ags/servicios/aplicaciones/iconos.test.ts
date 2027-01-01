// Resolución del icono de una ventana: tema activo, recurso hicolor/flatpak y, para juegos de
// Steam, cualquier pack instalado. El orden de preferencia es lo que se ve en la barra.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const existentes = new Set<string>()
const tema = new Set<string>()
let entrada: any = null
let activo = "Activo"
let ahora = 1
let consultas = 0
let ociosas: Array<() => void> = []
const ocioso = () => { for (const fn of ociosas.splice(0)) fn() }
let cambiarTema = () => {}
let cambiarCatalogo = () => {}
const directorios: Record<string, string[]> = { "/sis/share/icons": ["hicolor", "Apagado", "Activo"] }
simular({
  "gi://Gdk": { default: { Display: { get_default: () => ({}) } } },
  "ags/gtk4": { Gtk: { IconTheme: { get_for_display: () => ({
    has_icon: (n: string) => tema.has(n), get_theme_name: () => activo,
    get_search_path: () => ["/gtk/icons", "/gtk/pixmaps"],
    connect: (_senal: string, fn: () => void) => { cambiarTema = fn },
  }) } } },
  "gi://GLib": { default: {
    FileTest: { IS_REGULAR: 1, IS_DIR: 2 },
    get_monotonic_time: () => ahora,
    PRIORITY_DEFAULT_IDLE: 200, SOURCE_REMOVE: false,
    idle_add: (_p: number, fn: () => void) => ociosas.push(fn),
    source_remove: () => { ociosas = [] },
    get_user_data_dir: () => "/casa/.local/share", get_system_data_dirs: () => ["/sis/share"],
    get_home_dir: () => "/casa",
    build_filenamev: (p: string[]) => p.join("/"),
    path_get_basename: (r: string) => r.split("/").pop(),
    file_test: (r: string, t: number) => { consultas++; return t === 2 ? true : existentes.has(r) },
    Dir: { open: (r: string) => {
      const n = directorios[r]
      if (!n) throw new Error("no existe")
      let i = 0
      return { read_name: () => n[i++] ?? null, close: () => {} }
    } },
  } },
  "gi://Gio": { default: {
    File: { new_for_path: (r: string) => r },
    FileIcon: { new: (ruta: string) => conFichero(ruta) },
  } },
  "./entradasEscritorio": {
    obtenerEntradaEscritorio: () => entrada,
    obtenerEntradaEscritorioPorCandidatos: () => entrada,
    observarCambiosAplicaciones: (fn: () => void) => { cambiarCatalogo = fn },
  },
})
const m = await import("../../../../ags/servicios/aplicaciones/iconos.ts")
const { observarCambiosIconos } = await import("../../../../ags/servicios/aplicaciones/iconosSistema.ts")
function ruta(cliente: { class?: string }) {
  const icono = m.obtenerIconoOriginalAplicacion(cliente) as ReturnType<typeof conFichero> | null
  return icono?.get_file().get_path() ?? null
}
const conNombres = (...n: string[]) => ({ get_names: () => n })
const conFichero = (r: string | null) => ({ get_file: () => ({ get_path: () => r }) })
beforeEach(() => {
  entrada = null
  activo = "Activo"
  tema.clear()
  existentes.clear()
  cambiarTema()
})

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
  assert.equal(ruta({}), "/var/lib/flatpak/exports/share/icons/hicolor/scalable/apps/pintor.svg")
  entrada = null
  existentes.add("/sis/share/icons/hicolor/48x48/apps/terminal.png")
  assert.equal(ruta({ class: "Terminal" }), "/sis/share/icons/hicolor/48x48/apps/terminal.png")
  existentes.add("/gtk/icons/hicolor/scalable/apps/desde-gtk.svg")
  assert.equal(ruta({ class: "desde-gtk" }), "/gtk/icons/hicolor/scalable/apps/desde-gtk.svg")
})

test("Steam: busca en packs no activos, con el activo primero; otras apps no", () => {
  existentes.add("/sis/share/icons/Apagado/48/apps/steam_icon_7.svg")
  existentes.add("/sis/share/icons/Activo/apps/48/steam_icon_7.svg")
  existentes.add("/sis/share/icons/Apagado/48/apps/editor.svg")
  assert.equal(ruta({ class: "steam_app_7" }), "/sis/share/icons/Activo/apps/48/steam_icon_7.svg")
  assert.equal(m.obtenerIconoOriginalAplicacion({ class: "editor" }), null)
  assert.equal(m.obtenerIconoOriginalAplicacion({ class: "steam_app_8" }), null)
})

test("un cambio de catálogo recupera iconos ausentes y avisa tras invalidar", () => {
  const cliente = { class: "nueva" }
  const fichero = "/casa/.local/share/icons/hicolor/scalable/apps/nueva.svg"
  const vistos: Array<string | null> = []
  const dejar = observarCambiosIconos(() => vistos.push(ruta(cliente)))
  assert.equal(ruta(cliente), null)
  existentes.add(fichero)
  cambiarCatalogo()
  cambiarTema()
  cambiarCatalogo()
  assert.deepEqual(vistos, [], "no recalcula dentro de la señal")
  ocioso()
  assert.deepEqual(vistos, [fichero], "una ráfaga refresca una sola vez")
  cambiarCatalogo()
  dejar()
  ocioso()
  cambiarCatalogo()
  ocioso()
  assert.deepEqual(vistos, [fichero])
})

test("al cambiar el tema se reordena el arte de Steam cacheado", () => {
  const cliente = { class: "steam_app_7" }
  const primerTema = "/sis/share/icons/Activo/apps/48/steam_icon_7.svg"
  const segundoTema = "/sis/share/icons/Apagado/48/apps/steam_icon_7.svg"
  existentes.add(primerTema)
  existentes.add(segundoTema)
  assert.equal(ruta(cliente), primerTema)
  activo = "Apagado"
  cambiarTema()
  assert.equal(ruta(cliente), segundoTema)
})

test("descarta ficheros borrados y reintenta ausencias también sin señales", () => {
  const cliente = { class: "cambiante" }
  const fichero = "/sis/share/icons/hicolor/scalable/apps/cambiante.svg"
  existentes.add(fichero)
  assert.equal(ruta(cliente), fichero)
  existentes.delete(fichero)
  assert.equal(ruta(cliente), null)
  existentes.add(fichero)
  ahora += 31_000_000
  assert.equal(ruta(cliente), fichero)
})

test("un acierto no caduca: solo comprueba su fichero", () => {
  const cliente = { class: "estable" }
  existentes.add("/sis/share/icons/hicolor/16x16/apps/estable.xpm")
  ruta(cliente)
  ahora += 31_000_000
  consultas = 0
  ruta(cliente)
  assert.equal(consultas, 1)
})

test("no busca temas en pixmaps", () => {
  directorios["/gtk/pixmaps"] = ["suelto"]
  existentes.add("/gtk/pixmaps/suelto/48/apps/steam_icon_9.png")
  try {
    assert.equal(ruta({ class: "steam_app_9" }), null)
  } finally {
    delete directorios["/gtk/pixmaps"]
  }
})
