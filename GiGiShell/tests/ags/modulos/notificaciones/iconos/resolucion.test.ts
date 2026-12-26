// Qué icono sale en una notificación: lo que envía la app, su nombre en el tema o su .desktop.
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../../../servicios/energia/_falsos.ts"

const pendientes: (() => void)[] = []
const ficherosReales = new Set(["/i/real.png", "/i/app.png"])
const enTema = new Set(["mi-app", "firefox", "tema-desktop"])
let cambiaTema: () => void = () => {}, cambianApps: () => void = () => {}
class FileIcon { ruta: string; constructor(r: string) { this.ruta = r } static new(f: any) { return new FileIcon(f.ruta) } get_file() { return { get_path: () => this.ruta } } }
class ThemedIcon { nombres: string[]; constructor(n: string[]) { this.nombres = n } static new(n: string) { return new ThemedIcon([n]) } get_names() { return this.nombres } }
const escritorios: Record<string, any> = {
  "Con Tema": new ThemedIcon(["tema-desktop"]), "Sin Tema": new ThemedIcon(["inexistente"]),
  "Con Fichero": new FileIcon("/i/app.png"), "Fichero Roto": new FileIcon("/i/no.png"),
}
simular({
  "ags/gtk4": {
    Gdk: { Display: { get_default: () => ({}) } },
    Gtk: { IconTheme: { get_for_display: () => ({ has_icon: (n: string) => enTema.has(n), connect: (_s: string, f: () => void) => { cambiaTema = f } }) } },
  },
  "gi://GLib": { default: {
    ...GLib, FileTest: { IS_REGULAR: 1 }, file_test: (r: string) => ficherosReales.has(r),
    idle_add: (_p: number, f: () => void) => (pendientes.push(f), pendientes.length),
    source_remove: (i: number) => delete pendientes[i - 1],
  } },
  "gi://Gio": { default: { FileIcon, ThemedIcon, File: {
    new_for_path: (r: string) => ({ ruta: r }), new_for_uri: (u: string) => ({ ruta: u.replace("file://", "") }),
  } } },
  "../../../servicios/aplicaciones/entradasEscritorio": {
    obtenerEntradaEscritorio: (c: { class: string }) => (escritorios[c.class] ? { icono: escritorios[c.class] } : null),
    observarCambiosAplicaciones: (f: () => void) => { cambianApps = f },
  },
})
const m = await import("../../../../../ags/modulos/notificaciones/iconos/resolucion.ts")
const icono = (i: string, app = "") => m.resolverIconoNotificacion(i, app) as any

test("rutas y URIs solo si el fichero existe", () => {
  assert.equal(icono("/i/real.png").ruta, "/i/real.png")
  assert.equal(icono("file:///i/real.png").ruta, "/i/real.png")
  assert.equal(icono("/i/no.png"), null)
})

test("nombre de tema tal cual, en minúsculas o con guiones", () => {
  assert.deepEqual(icono("Mi App").nombres, ["mi-app"])
  assert.deepEqual(icono("", "Firefox").nombres, ["firefox"])
  assert.deepEqual(icono("/i/no.png", "Firefox").nombres, ["firefox"])
})

test("si no, el del .desktop siempre que se pueda pintar", () => {
  assert.deepEqual(icono("", "Con Tema").nombres, ["tema-desktop"])
  assert.equal(icono("", "Con Fichero").ruta, "/i/app.png")
  for (const app of ["Sin Tema", "Fichero Roto", "Desconocida", ""]) assert.equal(icono("", app), null)
})

test("al cambiar el tema o las apps se avisa una vez y se olvida lo cacheado", () => {
  assert.equal(icono("nuevo"), null)
  let avisos = 0
  console.error = () => {}
  const bajaRota = m.observarCambiosIconos(() => { throw new Error("x") })
  const baja = m.observarCambiosIconos(() => avisos++)
  enTema.add("nuevo")
  cambiaTema(); cambianApps()
  pendientes.splice(0).forEach((f) => f())
  assert.equal(avisos, 1)
  assert.deepEqual(icono("nuevo").nombres, ["nuevo"])
  cambianApps()
  baja(); bajaRota()
  assert.equal(pendientes.filter(Boolean).length, 0, "sin observadores se cancela el aviso")
})
