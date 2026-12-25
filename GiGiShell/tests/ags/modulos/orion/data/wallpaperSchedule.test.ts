import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import {
  normalizar, sinRuta, sinFranjasDe, conAjusteDe, rutasMovidas, conRutasMovidas,
  normalizarHora, horaParaTramoNuevo, franjaActual, esApto, tramoVigente, entidades, limites,
} from "../../../../../ags/modulos/orion/data/wallpaperSchedule.ts"

const franjas = [{ id: "dia", nombre: "Día", start: "07:00" }, { id: "noche", nombre: "Noche", start: "21:00" }]

test("normalizar conserva énfasis y colores, y limpia lo inválido", () => {
  const cfg = normalizar({ franjas, fondos: {
    "/a.jpg": { franjas: ["dia", "borrada"], sinEnfasis: true, acentos: ["#AABBCC", "x", null] },
    "/b.mp4": { sinEnfasis: false, acentos: [null, null, null] },
    "/c.png": { franjas: ["borrada"], acentos: ["#010203"] },
    "/d.png": "basura",
  } })
  assert.deepEqual(cfg.fondos, {
    "/a.jpg": { franjas: ["dia"], sinEnfasis: true, acentos: ["#aabbcc", null, null] },
    "/c.png": { acentos: ["#010203", null, null] },
  })
})

test("sacar de un grupo / agrupar quita solo las franjas", () => {
  const cfg = normalizar({ franjas, grupos: [{ id: "g1", nombre: "G", tramos: [{ start: "00:00", paths: ["/a.jpg", "/b.jpg"] }] }],
    fondos: { "/a.jpg": { franjas: ["dia"], sinEnfasis: true }, "/b.jpg": { franjas: ["dia"] } } })
  const sin = sinRuta(cfg, "/a.jpg")
  assert.deepEqual(sin.fondos["/a.jpg"], { sinEnfasis: true })
  assert.deepEqual(sin.grupos[0].tramos[0].paths, ["/b.jpg"])
  assert.equal("/b.jpg" in sinFranjasDe(cfg.fondos, "/b.jpg"), false)
})

test("conAjusteDe quita la entrada cuando se queda vacía", () => {
  const f = conAjusteDe({ "/a": { sinEnfasis: true } }, "/a", { sinEnfasis: undefined })
  assert.deepEqual(f, {})
  assert.deepEqual(conAjusteDe({}, "/a", { acentos: ["#000000", null, null] }), { "/a": { acentos: ["#000000", null, null] } })
})

test("normalizar conserva solo los ajustes de imagen y vídeo que se apartan del neutro", () => {
  const cfg = normalizar({ fondos: {
    "/a.jpg": { imagen: { brillo: 250, gamma: 1, raro: 3 }, video: { velocidad: 1.27, volumen: 0 } },
    "/b.jpg": { imagen: { gamma: 1 } },
  } })
  assert.deepEqual(cfg.fondos, { "/a.jpg": { imagen: { brillo: 100 }, video: { velocidad: 1.25 } } })
})

test("mover un fondo de carpeta conserva su grupo, franjas y ajustes", () => {
  const cfg = normalizar({ franjas, grupos: [{ id: "g1", nombre: "G", tramos: [{ start: "00:00", paths: ["/w/a.jpg", "/w/b.jpg"] }] }],
    fondos: { "/w/a.jpg": { sinEnfasis: true }, "/w/c.jpg": { franjas: ["dia"] } } })
  const mapa = rutasMovidas(
    { "/w/a.jpg": "1", "/w/b.jpg": "2", "/w/c.jpg": "3" },
    { "/w/x/a.jpg": "1", "/w/b.jpg": "2", "/w/x/otro nombre.jpg": "3", "/w/nuevo.jpg": "4" })
  assert.deepEqual([...mapa], [["/w/a.jpg", "/w/x/a.jpg"], ["/w/c.jpg", "/w/x/otro nombre.jpg"]])
  const nueva = conRutasMovidas(cfg, mapa)
  assert.deepEqual(nueva.grupos[0].tramos[0].paths, ["/w/x/a.jpg", "/w/b.jpg"])
  assert.deepEqual(nueva.fondos, { "/w/x/a.jpg": { sinEnfasis: true }, "/w/x/otro nombre.jpg": { franjas: ["dia"] } })
})

test("el mismo nombre en otra carpeta no es el mismo fondo", () => {
  assert.equal(rutasMovidas({ "/w/a.jpg": "1" }, { "/w/x/a.jpg": "2" }).size, 0)
  // Dos que se llaman igual, movidos a la vez: cada uno a lo suyo.
  assert.deepEqual([...rutasMovidas({ "/w/x/a.jpg": "1", "/w/y/a.jpg": "2" }, { "/w/z/a.jpg": "2", "/w/a.jpg": "1" })],
    [["/w/x/a.jpg", "/w/a.jpg"], ["/w/y/a.jpg", "/w/z/a.jpg"]])
})

test("copias idénticas no se emparejan, y uno movido encima de otro manda", () => {
  assert.equal(rutasMovidas({ "/w/a.jpg": "1" }, { "/w/x/a.jpg": "1", "/w/y/a.jpg": "1" }).size, 0)
  assert.equal(rutasMovidas({ "/w/a.jpg": "1" }, { "/w/a.jpg": "1", "/w/x/a.jpg": "1" }).size, 0)
  const cfg = normalizar({ franjas, fondos: { "/w/x/a.jpg": { sinEnfasis: true }, "/w/a.jpg": { franjas: ["dia"] } } })
  const mapa = rutasMovidas({ "/w/x/a.jpg": "1", "/w/a.jpg": "2" }, { "/w/a.jpg": "1" })
  assert.deepEqual(conRutasMovidas(cfg, mapa).fondos, { "/w/a.jpg": { sinEnfasis: true } })
})

test("hora tecleada de cualquier manera; lo que no es una hora, null", () => {
  for (const [texto, hora] of [["7", "07:00"], ["730", "07:30"], ["7.30", "07:30"], ["23h59", "23:59"]]) {
    assert.equal(normalizarHora(texto), hora, texto)
  }
  for (const no of ["24:00", "7:60", "", "siete", "12345"]) assert.equal(normalizarHora(no), null, no)
})

test("un tramo nuevo cae en el hueco mayor, cruzando medianoche, sin repetir inicio", () => {
  assert.equal(horaParaTramoNuevo([]), 0)
  assert.equal(horaParaTramoNuevo([480, 1000]), 20)
  assert.equal(horaParaTramoNuevo([600]), 1320)
  const juntos = Array.from({ length: 288 }, (_, i) => i * 5).filter(m => m !== 30)
  assert.equal(horaParaTramoNuevo(juntos), 30)
})

const cfg = normalizar({
  franjas,
  grupos: [{ id: "g", tramos: [{ start: "20:00", paths: ["/n"] }, { start: "06:00", paths: [] }] }],
  fondos: { "/sol": { franjas: ["dia"] } },
})
const PATHS = ["/n", "/sol", "/libre"]

test("la rejilla: un grupo es una tarjeta, antes del primer inicio rige lo de ayer", () => {
  const vista = (ahora: number) => entidades(cfg, PATHS, ahora)
    .map(e => [e.tipo === "grupo" ? e.grupo.id : e.path, e.activo])
  assert.deepEqual(vista(30), [["g", true], ["/sol", false], ["/libre", true]])
  assert.deepEqual(vista(12 * 60), [["g", false], ["/sol", true], ["/libre", true]])
  assert.deepEqual(sinRuta(cfg, "/n").grupos, [], "un grupo sin imágenes desaparece")
})

// La vigencia está escrita dos veces (aquí para pintar, en Python para decidir): que no diverjan.
const PYTHON = `
import json, sys
sys.path.insert(0, sys.argv[1])
import seleccion_fondos as s
cfg, rutas = json.load(sys.stdin)
print(json.dumps({"limites": s.limites(cfg), "horas": [
  [s.franja_actual(cfg, m), [s.es_apto(cfg, r, m) for r in rutas],
   [s.tramo_actual(g, m, rutas) for g in cfg["grupos"]]] for m in range(0, 1440, 5)]}))
`

const sinPython = spawnSync("python3", ["--version"]).status !== 0

test("Orion y seleccion_fondos.py ven la misma vigencia a cualquier hora", { skip: sinPython && "sin python3" }, () => {
  const lib = fileURLToPath(new URL("../../../../../hypr/scripts/lib", import.meta.url))
  const r = spawnSync("python3", ["-B", "-c", PYTHON, lib], { input: JSON.stringify([cfg, PATHS]), encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), {
    limites: limites(cfg),
    horas: Array.from({ length: 288 }, (_, i) => i * 5).map(m => [
      franjaActual(cfg, m)?.id ?? null,
      PATHS.map(p => esApto(cfg, p, m)),
      cfg.grupos.map(g => tramoVigente(g, m)),
    ]),
  })
})
