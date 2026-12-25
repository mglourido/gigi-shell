import { test } from "node:test"
import assert from "node:assert/strict"
import { normalizar, sinRuta, sinFranjasDe, conAjusteDe, rutasMovidas, conRutasMovidas } from "../../../../../ags/modulos/orion/data/wallpaperSchedule.ts"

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
