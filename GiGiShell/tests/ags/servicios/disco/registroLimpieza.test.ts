import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ficheros, simular } from "../energia/_falsos.ts"

const RUTA = "/falso/cache/gigishell/limpieza.json"
ficheros.set(RUTA, `{"ultima":1000}`) // formato de antes de existir `ultimaAuto`
simular({
  "gi://GLib": { default: { ...GLib, get_user_cache_dir: () => "/falso/cache" } },
  "ags": { createState },
})
const r = await import("../../../../ags/servicios/disco/registroLimpieza.ts")

test("el fichero viejo hereda la marca como automática, y uno roto es «nunca»", () => {
  assert.deepEqual(r.registroLimpieza.get(), { ultima: 1000, ultimaAuto: 1000, ultimaManual: 0 })
  ficheros.set(RUTA, "{ roto")
  r.releerRegistroLimpieza()
  assert.deepEqual(r.registroLimpieza.get(), { ultima: 0, ultimaAuto: 0, ultimaManual: 0 })
})

test("una limpieza suelta no reinicia el intervalo ni pisa lo que escribió el script", () => {
  ficheros.set(RUTA, `{"ultima":2000,"ultimaAuto":1500,"ultimaManual":2000}`)
  r.marcarLimpiezaManual()
  const escrito = JSON.parse(ficheros.get(RUTA)!)
  assert.deepEqual([escrito.ultima, escrito.ultimaAuto], [2000, 1500])
  assert.ok(escrito.ultimaManual > 2000)
})

test("cuenta atrás de la autolimpieza y su texto", () => {
  const marcas = { ultima: 10_000, ultimaAuto: 0, ultimaManual: 0 }
  assert.equal(r.segundosHastaAutolimpieza(marcas, 1, 10_600), 3000)
  assert.equal(r.segundosHastaAutolimpieza(marcas, 1, 99_999), 0)
  assert.equal(r.formatearDuracion(1), "1 min")
  assert.equal(r.formatearDuracion(8 * 60), "8 min")
  assert.equal(r.formatearDuracion(5 * 3600 + 12 * 60), "5 h 12 min")
  assert.equal(r.formatearDuracion(3 * 86400 + 4 * 3600), "3 d 4 h")
})
