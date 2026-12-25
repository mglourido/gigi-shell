import { test } from "node:test"
import assert from "node:assert/strict"
import { decidirAcento, coloresVisibles, ACENTOS_FABRICA } from "../../../../ags/servicios/fondos/acentoAjustes.ts"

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
