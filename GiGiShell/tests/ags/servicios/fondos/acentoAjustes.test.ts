import { test } from "node:test"
import assert from "node:assert/strict"
import {
  decidirAcento, coloresVisibles, ACENTOS_FABRICA, CLAVES, DEFINICIONES, argumentoParametros,
  leerAjustes, normalizarParametros, paletaEfectiva, parametrosFabrica, serializarAjustes, sonFabrica, ajustesFabrica,
} from "../../../../ags/servicios/fondos/acentoAjustes.ts"

const base = { activado: true, video: false, acentoVideos: true, fondo: null, manuales: [null, null, null] }

test("apagado manda sobre todo", () => {
  assert.deepEqual(decidirAcento({ ...base, activado: false, fondo: { acentos: ["#112233"] } }), { tipo: "apagado" })
})

test("vídeo con el ajuste de vídeos apagado → fábrica, antes que los colores propios", () => {
  const d = decidirAcento({ ...base, video: true, acentoVideos: false, fondo: { acentos: ["#112233"] } })
  assert.deepEqual(d, { tipo: "fabrica", motivo: "apagado-video" })
  assert.equal(decidirAcento({ ...base, video: true }).tipo, "paleta")
})

test("quitar enfatización → fábrica aunque haya colores propios", () => {
  assert.deepEqual(decidirAcento({ ...base, fondo: { sinEnfasis: true, acentos: ["#112233"] } }),
    { tipo: "fabrica", motivo: "sin-enfasis" })
})

test("los colores propios mandan sobre los fijados en Ajustes; los null caen al fijado", () => {
  const d = decidirAcento({ ...base, fondo: { acentos: ["#AABBCC", null, "basura"] }, manuales: ["#000001", "#000002", null] })
  assert.deepEqual(d, { tipo: "paleta", manuales: ["#aabbcc", "#000002", null] })
})

test("sin ficha: los fijados de Ajustes tal cual", () => {
  assert.deepEqual(decidirAcento({ ...base, fondo: undefined, manuales: [null, "#000002", null] }),
    { tipo: "paleta", manuales: [null, "#000002", null] })
})

test("colores visibles: fijado > extraído > fábrica", () => {
  assert.deepEqual(coloresVisibles(["#a00000", "#b00000", "#c00000"], [null, "#000002", null]), ["#a00000", "#000002", "#c00000"])
  assert.deepEqual(coloresVisibles(null, ["#000001", null, null]), ["#000001", ACENTOS_FABRICA[1], ACENTOS_FABRICA[2]])
})

test("acento.json roto o a medias degrada a fábrica campo a campo", () => {
  for (const datos of [null, "x", 7, {}, { parametros: "x", manuales: 3 }]) assert.ok(sonFabrica(leerAjustes(datos)))
  const a = leerAjustes({ parametros: { satMin: "1", valMin: 99, sobra: 1 }, manuales: ["#FF0000", "rojo"] })
  assert.equal(a.parametros.satMin, DEFINICIONES.satMin.valor)
  assert.equal(a.parametros.valMin, DEFINICIONES.valMin.max)
  assert.ok(!("sobra" in a.parametros))
  assert.deepEqual(a.manuales, ["#ff0000", null, null])
  assert.deepEqual(leerAjustes(JSON.parse(JSON.stringify(serializarAjustes(a)))), a)
})

test("los pares mínimo/máximo nunca quedan desordenados (dejarían todo fondo sin acento)", () => {
  const p = normalizarParametros({ valMinCandidato: 0.9, valMaxCandidato: 0.1, satMin: 1, satMax: 0, cromaMin: 5, cromaMinRelajado: 50 })
  assert.ok(p.valMinCandidato <= p.valMaxCandidato)
  assert.ok(p.satMin <= p.satMax)
  assert.ok(p.cromaMinRelajado <= p.cromaMin)
  assert.deepEqual(normalizarParametros(ajustesFabrica().parametros), parametrosFabrica())
})

test("el argumento del extractor lleva todo en orden fijo: entra en el sello de la caché", () => {
  const alReves = Object.fromEntries(Object.entries(parametrosFabrica()).reverse())
  assert.equal(argumentoParametros(alReves), argumentoParametros(parametrosFabrica()))
  assert.deepEqual(Object.keys(JSON.parse(argumentoParametros(alReves).replace("--parametros=", ""))), CLAVES)
})

test("un acento fijado se respeta aunque el fondo no dé paleta", () => {
  assert.equal(paletaEfectiva(null, [null, null, null]), null)
  assert.deepEqual(paletaEfectiva(null, ["#111111", null, null]), ["#111111", ACENTOS_FABRICA[1], ACENTOS_FABRICA[2]])
})
