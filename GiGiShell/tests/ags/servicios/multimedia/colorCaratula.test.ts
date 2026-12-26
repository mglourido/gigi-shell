// Color de la carátula: paleta fija, elección del color dominante y caché por ruta.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

type RGB = [number, number, number]
/** Pixbuf sintético de una fila: franjas [color, píxeles]. */
function pixbuf(...franjas: [RGB, number][]) {
  const px = franjas.flatMap(([c, n]) => Array<RGB>(n).fill(c))
  return {
    get_pixels: () => new Uint8Array(px.flat()), get_width: () => px.length, get_height: () => 1,
    get_n_channels: () => 3, get_rowstride: () => px.length * 3,
  } as any
}
let lecturas = 0
const imagenes = new Map<string, any>()
simular({ "gi://GdkPixbuf": { default: { Pixbuf: { new_from_file_at_scale: (r: string) => {
  lecturas++
  const p = imagenes.get(r)
  if (!p) throw new Error("ilegible")
  return p
} } } } })
const m = await import("../../../../ags/servicios/multimedia/colorCaratula.ts")

test("conversiones", () => {
  assert.deepEqual(m.hexToRgb("#89b4fa"), [137, 180, 250])
  assert.equal(m.rgbToCss([1, 2, 3]), "rgb(1, 2, 3)")
  for (const c of [[200, 30, 60], [12, 200, 150], [90, 90, 90], [255, 255, 255]] as RGB[]) {
    assert.deepEqual(m.hslToRgb(m.rgbToHsl(c)), c)
  }
  assert.deepEqual(m.cssRgbToTuple("basura"), [137, 180, 250])
})

test("el acento sale de la paleta fija por tono; rosa y rojo con sus cortes medidos", () => {
  const acento = (c: RGB) => m.tonosDeAcento(m.rgbToCss(c)).acento
  assert.deepEqual(acento([255, 0, 0]), [234, 65, 71])
  assert.deepEqual(acento([255, 0, 90]), [253, 47, 177], "339º es rosa")
  assert.deepEqual(acento([255, 0, 40]), [234, 65, 71], "351º ya es rojo")
  assert.deepEqual(acento([0, 255, 0]), [119, 253, 47])
  assert.deepEqual(acento([0, 0, 255]), [47, 74, 253])
  const gris = m.tonosDeAcento("rgb(128, 128, 128)")
  assert.deepEqual([gris.acento, gris.acentoLegible], [[45, 56, 85], [142, 144, 154]])
  const verde = m.tonosDeAcento("rgb(0, 255, 0)")
  assert.deepEqual(verde.acentoLegible, verde.acento)
  assert.deepEqual(verde.ondas, [[119, 253, 47], [166, 251, 57], [212, 255, 174], [255, 255, 255], [128, 253, 60]])
})

test("color dominante: el que más ocupa y es vivo; sin tinte suficiente, gris", () => {
  const rojo: RGB = [220, 20, 20], azul: RGB = [20, 20, 220], gris: RGB = [90, 90, 90]
  const casiRojo = m.dominantPixbufColor(pixbuf([rojo, 80], [azul, 20]))
  assert.ok(casiRojo[0] > 200 && casiRojo[2] < 40, String(casiRojo))
  const casiAzul = m.dominantPixbufColor(pixbuf([rojo, 20], [azul, 80]))
  assert.ok(casiAzul[2] > 200 && casiAzul[0] < 40, String(casiAzul))
  assert.deepEqual(m.dominantPixbufColor(pixbuf([gris, 97], [rojo, 3])), [128, 128, 128])
  assert.notDeepEqual(m.dominantPixbufColor(pixbuf([gris, 80], [rojo, 20])), [128, 128, 128])
})

test("paleta: colores distintos, el principal primero, sin negros ni blancos", () => {
  const p = pixbuf([[200, 30, 30], 50], [[196, 34, 34], 20], [[30, 30, 200], 20],
    [[0, 0, 0], 30], [[255, 255, 255], 30])
  const paleta = m.paletaPixbuf(p, 4)
  assert.equal(paleta.length, 2)
  assert.ok(paleta[0][0] > 150 && paleta[1][2] > 150, JSON.stringify(paleta))
  assert.equal(m.paletaPixbuf(p, 1).length, 1)
  assert.deepEqual(m.paletaPixbuf(pixbuf([[100, 100, 100], 10]), 3), [])
})

test("por ruta: se lee una vez, con respaldo si es ilegible, y la caché está acotada", () => {
  imagenes.set("/c/1", pixbuf([[220, 20, 20], 10]))
  const semilla = m.semillaDeCaratula("/c/1")
  assert.match(semilla, /^rgb\(\d+, \d+, \d+\)$/)
  m.semillaDeCaratula("/c/1")
  assert.equal(lecturas, 1)
  assert.equal(m.semillaDeCaratula("/c/rota"), m.ACENTO_MEDIA_PREDETERMINADO)
  assert.deepEqual(m.paletaDeCaratula("/c/rota", 3), [])
  for (let i = 0; i < 32; i++) m.semillaDeCaratula(`/c/n${i}`)
  lecturas = 0
  m.semillaDeCaratula("/c/1")
  assert.equal(lecturas, 1, "la más vieja se expulsó")
})
