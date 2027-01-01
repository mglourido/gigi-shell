// Carga y migración con un disco en memoria: nada de esto toca $HOME.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, GLib, ficheros, relojes, turno, vencer } from "../../../servicios/energia/_falsos.ts"

let falloAlEscribir = false
const escrituras: { titulo?: string; terminar: (ok: boolean) => void }[] = []
const texto = (v: string | Uint8Array) => typeof v === "string" ? v : new TextDecoder().decode(v)
simular({
  "gi://GLib": {
    default: {
      ...GLib,
      file_test: (r: string) => ficheros.has(r),
      file_set_contents: (r: string, v: string | Uint8Array) => {
        if (falloAlEscribir) throw new Error("disco lleno")
        ficheros.set(r, texto(v))
        return true
      },
      unlink: (r: string) => (ficheros.delete(r) ? 0 : -1),
    },
  },
  "../../../servicios/almacenamiento/json.ts": {
    rutaConfig: (n: string) => `/falso/gigishell/${n}`,
    cargarJsonCrudo: (r: string) => {
      try { return JSON.parse(ficheros.get(r)!) } catch { return null }
    },
    saveJsonAsync: (_r: string, datos: any, _etiqueta: string, _modo: unknown, terminar: (ok: boolean) => void) => {
      escrituras.push({ titulo: datos.eventos[0]?.titulo, terminar })
    },
  },
})
const { cargarCalendario, crearGuardadoCalendario, RUTA_CALENDARIO, RUTA_ANTIGUA, RUTA_SYNC } =
  await import("../../../../../ags/modulos/calendario/persistencia/repositorio.ts")

const evento = { id: "e1", titulo: "Cita", todoElDia: true, inicio: { fecha: "2026-03-10" }, fin: { fecha: "2026-03-10" } }
const copias = () => [...ficheros.keys()].filter((r) => r.startsWith(`${RUTA_CALENDARIO}.ilegible`))

beforeEach(() => {
  ficheros.clear()
  falloAlEscribir = false
  escrituras.length = 0
  relojes.clear()
})

test("un fichero sano se carga sin copias ni reiniciar la sincronización", () => {
  ficheros.set(RUTA_CALENDARIO, JSON.stringify({ version: 1, eventos: [evento] }))
  ficheros.set(RUTA_SYNC, "{}")
  assert.equal(cargarCalendario().eventos.length, 1)
  assert.deepEqual(copias(), [])
  assert.ok(ficheros.has(RUTA_SYNC))
})

test("lo que no se puede leer se aparta antes de que el siguiente guardado lo pise", () => {
  const casos = [
    '{"version":1,"eventos":[{"id":"e1",',
    JSON.stringify({ version: 1, eventos: [evento, { id: "roto" }] }),
    JSON.stringify({ version: 2, eventos: [], nuevo: true }),
  ]
  for (const original of casos) {
    ficheros.clear()
    ficheros.set(RUTA_CALENDARIO, original)
    ficheros.set(RUTA_SYNC, "{}")
    assert.doesNotThrow(() => cargarCalendario())
    assert.equal(copias().length, 1, original)
    assert.equal(ficheros.get(copias()[0]), original)
    // Con el token incremental, Google no reenviaría los eventos perdidos.
    assert.ok(!ficheros.has(RUTA_SYNC))
  }
})

test("sin calendario no queda un token de sincronización huérfano", () => {
  ficheros.set(RUTA_SYNC, "{}")
  assert.deepEqual(cargarCalendario().eventos, [])
  assert.ok(!ficheros.has(RUTA_SYNC))
})

test("migración: escribe el destino y solo entonces borra el original", () => {
  const antiguo = JSON.stringify([{ id: "v1", title: "Vieja", date: "2026-03-10", allDay: true }])
  ficheros.set(RUTA_ANTIGUA, antiguo)
  falloAlEscribir = true
  assert.equal(cargarCalendario().eventos.length, 1)
  assert.equal(ficheros.get(RUTA_ANTIGUA), antiguo)
  falloAlEscribir = false
  assert.equal(cargarCalendario().eventos.length, 1)
  assert.ok(!ficheros.has(RUTA_ANTIGUA))
  assert.ok(ficheros.get(RUTA_CALENDARIO)!.includes("Vieja"))
})

test("un original antiguo ilegible se deja intacto", () => {
  ficheros.set(RUTA_ANTIGUA, "[{")
  assert.deepEqual(cargarCalendario().eventos, [])
  assert.equal(ficheros.get(RUTA_ANTIGUA), "[{")
})

test("la migración usa el directorio XDG de AGS y admite el origen histórico", () => {
  const historico = `${GLib.get_home_dir()}/.config/ags/calendar-events.json`
  assert.equal(RUTA_ANTIGUA, `${GLib.get_user_config_dir()}/ags/calendar-events.json`)
  ficheros.set(historico, JSON.stringify([{ id: "casa", title: "Histórico", date: "2026-03-10" }]))
  ficheros.set(RUTA_ANTIGUA, JSON.stringify([{ id: "xdg", title: "XDG", date: "2026-03-11" }]))
  assert.equal(cargarCalendario().eventos[0]?.titulo, "XDG")
  assert.equal(ficheros.has(RUTA_ANTIGUA), false)
  assert.ok(ficheros.has(historico))

  ficheros.delete(RUTA_CALENDARIO)
  assert.equal(cargarCalendario().eventos[0]?.titulo, "Histórico")
  assert.equal(ficheros.has(historico), false)
})


test("la escritura de una sincronización espera al guardado anterior y cancela el pendiente", async () => {
  ficheros.set(RUTA_CALENDARIO, JSON.stringify({ version: 1, eventos: [evento] }))
  const archivo = cargarCalendario()
  const { programar, guardarAhora } = crearGuardadoCalendario(() => archivo)

  programar()
  vencer()
  await turno()
  archivo.eventos = [{ ...archivo.eventos[0], titulo: "Sincronizada" }]
  programar()
  const resultado = guardarAhora()
  assert.equal(relojes.size, 0)
  assert.deepEqual(escrituras.map((e) => e.titulo), ["Cita"])

  escrituras[0].terminar(true)
  await turno()
  assert.deepEqual(escrituras.map((e) => e.titulo), ["Cita", "Sincronizada"])
  escrituras[1].terminar(true)
  assert.equal(await resultado, true)
})
