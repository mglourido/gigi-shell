// Nombre e icono de cada app en la mezcla de audio: .desktop, tema y, para juegos sin .desktop,
// PID, antepasados, clase o título de la ventana.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "../energia/_falsos.ts"

const [clientesJuego, ponerJuegos] = createState<any[]>([])
const entradas = new Map<string, { nombre: string }>()
const tema = new Set<string>()
let instalaciones: () => void = () => {}
simular({
  "gi://GLib": { default: {
    ...GLib, path_get_basename: (r: string) => r.split("/").pop(),
    file_read_link: (r: string) => {
      const v = ficheros.get(r)
      if (v === undefined) throw new Error("sin permiso")
      return v
    },
  } },
  "gi://Gio": { default: { AppInfoMonitor: { get: () => ({ connect: (_s: string, f: any) => { instalaciones = f } }) } } },
  "../aplicaciones/entradasEscritorio": {
    obtenerEntradaEscritorio: () => null,
    obtenerEntradaEscritorioPorCandidatos: (c: string[]) => c.map((x) => entradas.get(x)).find(Boolean) ?? null,
  },
  "../aplicaciones/iconos": {
    nombreIconoDesdeCandidatos: (c: string[]) => c.find((x) => tema.has(x)) ?? null,
    obtenerNombreIconoAplicacion: (j: any) => j.iconoTema ?? null,
    obtenerIconoOriginalAplicacion: (j: any) => j.gicono ?? null,
  },
  "../juegos/iconos": { GLIFO_JUEGO: "GLIFO" },
  "../juegos/registro": { clientesJuego },
})
const { presentacionApp } = await import("../../../../ags/servicios/multimedia/presentacionApps.ts")
const app = (nombre: string, extra: Record<string, string> = {}) =>
  ({ "application.name": nombre, "application.process.binary": nombre.toLowerCase(), ...extra })
beforeEach(() => { entradas.clear(); tema.clear(); ficheros.clear(); ponerJuegos([]); instalaciones() })

test("con .desktop y tema usa su nombre e icono; sin nada, el genérico del tipo", () => {
  presentacionApp(app("nada"), "speaker") // arranca los vigilantes
  entradas.set("reproductor", { nombre: "Reproductor Bonito" }); tema.add("reproductor")
  instalaciones()
  assert.deepEqual(presentacionApp(app("reproductor"), "speaker"),
    { nombre: "Reproductor Bonito", icono: "reproductor", gicono: null, glifo: null })
  assert.equal(presentacionApp(app("raro"), "speaker").icono, "audio-x-generic-symbolic")
  assert.equal(presentacionApp(app("raro"), "mic").icono, "audio-input-microphone-symbolic")
  assert.equal(presentacionApp(app("raro"), "mic").nombre, "Raro")
})

test("se cachea hasta que cambian las apps instaladas o los juegos", () => {
  const props = app("juegazo")
  assert.equal(presentacionApp(props, "speaker").glifo, null)
  tema.add("juegazo")
  assert.equal(presentacionApp(props, "speaker").icono, "audio-x-generic-symbolic")
  instalaciones()
  assert.equal(presentacionApp(props, "speaker").icono, "juegazo")
  tema.clear()
  ponerJuegos([{ class: "juegazo", title: "" }])
  assert.equal(presentacionApp(props, "speaker").glifo, "GLIFO")
})

test("juego sin icono de tema: por PID, por antepasado, por clase o por título", () => {
  ponerJuegos([{ pid: 500, class: "steam_app_1", title: "", iconoTema: "steam_icon_1" }])
  assert.equal(presentacionApp(app("uno.exe", { "application.process.id": "500" }), "speaker").icono, "steam_icon_1")
  ficheros.set("/proc/900/stat", "900 (sub (x)) S 700 1 1")
  ficheros.set("/proc/700/stat", "700 (wine) S 500 1 1")
  assert.equal(presentacionApp(app("dos.exe", { "application.process.id": "900" }), "speaker").icono, "steam_icon_1")
  ponerJuegos([{ class: "tres", title: "", gicono: "RECURSO" }])
  assert.equal(presentacionApp(app("tres"), "speaker").gicono, "RECURSO")
  ponerJuegos([{ class: "steam_app_2", title: "Carreras Inventadas (64-bit, DX11)" }])
  assert.equal(presentacionApp(app("Carreras Inventadas"), "speaker").glifo, "GLIFO")
})

test("un Chromium empotrado toma la identidad de la app anfitriona con .desktop", () => {
  const props = app("Chromium", { "application.process.id": "80", "application.process.binary": "tiendawebhelper" })
  ficheros.set("/proc/80/stat", "80 (h) S 60 1 1")
  ficheros.set("/proc/80/exe", "/opt/tienda/tiendawebhelper")
  ficheros.set("/proc/60/exe", "/opt/tienda/tienda (deleted)")
  const sin = presentacionApp(props, "speaker").nombre
  instalaciones()
  entradas.set("tienda", { nombre: "La Tienda" })
  assert.equal(presentacionApp(props, "speaker").nombre, "La Tienda")
  assert.notEqual(sin, "La Tienda")
})
