import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createComputed, createState, ficheros, simular } from "../energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/camara-uso.json"
ficheros.set(RUTA, JSON.stringify({ enUso: true, camaras: [] }))
let cambiar: (m: unknown, f: unknown, otro: unknown) => void = () => {}
const fichero = (r: string) => ({ get_basename: () => r.split("/").pop() })
simular({
  "gi://GLib": { default: { ...GLib, path_get_basename: (r: string) => r.split("/").pop() } },
  "gi://Gio": { default: {
    FileMonitorFlags: { NONE: 0, WATCH_MOVES: 1 },
    file_new_for_path: () => ({ monitor_directory: () => ({ connect: (_s: string, fn: typeof cambiar) => { cambiar = fn } }) }),
  } },
  "ags": { createState, createComputed },
})
const u = await import("../../../../ags/servicios/camara/uso.ts")
// El script escribe en un temporal y renombra encima.
const publicar = (contenido: string) => {
  ficheros.set(RUTA, contenido)
  cambiar(null, fichero(`${RUTA}.tmp`), fichero(RUTA))
}

test("el aviso de privacidad no se cree un `enUso` sin ninguna cámara detrás", () => {
  assert.equal(u.usoCamara.get().enUso, false)
  assert.equal(u.descripcionUso(u.usoCamara.get()), "Cámara libre")
})

test("un renombrado sobre el fichero actualiza, filtrando entradas rotas", () => {
  publicar(JSON.stringify({ desde: 5, camaras: [null, { nombre: "sin nodo" }, { nodo: "/dev/video0", apps: ["zoom", 3, "zoom"] }] }))
  assert.equal(u.camaraEnUso.get(), true)
  assert.equal(u.descripcionUso(u.usoCamara.get()), "Cámara en uso · zoom")
})

test("JSON a medias o nulo: cámara libre", () => {
  for (const malo of ['{"camaras":[', "null", '"x"']) {
    publicar(JSON.stringify({ camaras: [{ nodo: "/dev/video0" }] }))
    publicar(malo)
    assert.equal(u.camaraEnUso.get(), false, malo)
  }
})
