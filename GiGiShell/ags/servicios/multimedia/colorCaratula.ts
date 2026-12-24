// Color de la carátula para los reproductores del shell: la semilla que se saca
// de la imagen y los tonos derivados (acento de la barra y ondas). Lo comparten el reproductor de Quick Settings y la tarjeta "Sonando" de
// Orion, para que la misma pista tenga el mismo color en los dos sitios.

import GdkPixbuf from "gi://GdkPixbuf"

export const ACENTO_MEDIA_PREDETERMINADO = "#89b4fa"

export type RGB = [number, number, number]

export function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace("#", "")
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ]
}

export function rgbToCss([r, g, b]: [number, number, number]): string {
  return `rgb(${r}, ${g}, ${b})`
}

export function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]

  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

export function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ]
}

// **Paleta FIJA de One UI: la barra no lleva el color de la carátula, sino el de esta lista más
// cercano en tono.** Medido en 70 capturas de 35 canciones: solo salen estos trece colores, y
// siempre exactos. Las ondas también son constantes de cada entrada (de delante a atrás: capas
// 0, 1, 2 y 4 de `modulos/ajustes-rapidos/componentes/ondasProgreso.ts`; la 0 es la barra).
type EntradaPaleta = { acento: RGB; media: RGB; clara: RGB; trasera: RGB }
const ROSA: EntradaPaleta =
  { acento: [253, 47, 177], media: [223, 43, 188], clara: [255, 173, 235], trasera: [253, 66, 189] }
const PALETA: EntradaPaleta[] = [
  { acento: [234, 65, 71], media: [250, 48, 30], clara: [255, 148, 153], trasera: [255, 89, 90] },
  { acento: [229, 46, 0], media: [255, 73, 31], clara: [255, 164, 148], trasera: [255, 98, 37] },
  { acento: [229, 88, 0], media: [255, 122, 31], clara: [255, 180, 148], trasera: [255, 145, 71] },
  { acento: [229, 134, 0], media: [255, 156, 31], clara: [255, 198, 148], trasera: [255, 216, 73] },
  { acento: [253, 229, 47], media: [252, 235, 31], clara: [255, 255, 179], trasera: [254, 236, 80] },
  { acento: [119, 253, 47], media: [166, 251, 57], clara: [212, 255, 174], trasera: [128, 253, 60] },
  { acento: [47, 253, 236], media: [74, 250, 176], clara: [170, 255, 252], trasera: [68, 253, 238] },
  { acento: [47, 208, 253], media: [47, 250, 253], clara: [172, 254, 255], trasera: [59, 211, 253] },
  { acento: [47, 167, 253], media: [47, 190, 243], clara: [183, 247, 255], trasera: [70, 183, 253] },
  { acento: [47, 74, 253], media: [40, 80, 253], clara: [189, 211, 255], trasera: [83, 105, 253] },
  { acento: [219, 47, 253], media: [193, 57, 238], clara: [255, 175, 255], trasera: [222, 74, 253] },
  ROSA,
]
/** La de las carátulas sin color. */
const SIN_COLOR: EntradaPaleta =
  { acento: [45, 56, 85], media: [200, 200, 200], clara: [142, 144, 154], trasera: [74, 84, 113] }

function entradaPaleta(semilla: RGB): EntradaPaleta {
  const [h, s] = rgbToHsl(semilla)
  if (s === 0) return SIN_COLOR
  // El corte entre rosa y rojo no está a medio camino: hasta ~346° One UI pone rosa.
  if (h > 322 / 360 && h < 348 / 360) return ROSA
  const distancia = (e: EntradaPaleta) => {
    const d = Math.abs(rgbToHsl(e.acento)[0] - h)
    return Math.min(d, 1 - d)
  }
  return PALETA.reduce((mejor, e) => (distancia(e) < distancia(mejor) ? e : mejor))
}

export function cssRgbToTuple(rgb: string): [number, number, number] {
  const values = rgb.match(/\d+/g)?.map(Number)
  if (!values || values.length < 3) return hexToRgb(ACENTO_MEDIA_PREDETERMINADO)
  return [values[0], values[1], values[2]]
}

/** `acentoLegible` es para texto e iconos sobre fondo oscuro: el azul marino de las carátulas sin
 * color ahí no se ve y se cambia por su tono claro. */
export type TonosAcento = { acento: RGB; acentoLegible: RGB; ondas: RGB[] }
let tonosMemo: { clave: string; tonos: TonosAcento } | null = null

/** Memorizado por semilla: la barra lo pide en cada frame de las ondas y solo cambia con la
 * carátula. */
export function tonosDeAcento(css: string): TonosAcento {
  if (tonosMemo === null || tonosMemo.clave !== css) {
    const entrada = entradaPaleta(cssRgbToTuple(css))
    const { acento, media, clara, trasera } = entrada
    tonosMemo = {
      clave: css,
      tonos: {
        acento,
        acentoLegible: entrada === SIN_COLOR ? clara : acento,
        // La capa 3 no tiene tono propio: es un velo que aclara lo que pisa.
        ondas: [acento, media, clara, [255, 255, 255], trasera],
      },
    }
  }
  return tonosMemo.tonos
}


// Colores de la carátula para la PALETA del aura (`paletaPixbuf`). El color de la barra no sale
// de aquí, ver `dominantPixbufColor`.
type CuboColor = { r: number; g: number; b: number; chroma: number; count: number }

/** Cubos de color de la imagen (muestreada), de mayor a menor puntuación Material:
 * proporción·0.7 + (croma-48)·peso. El croma manda, pero un color muy poblado y algo
 * menos saturado puede ganar (como en monet). A igualdad gana el primero encontrado. */
function cubosPuntuados(pixbuf: GdkPixbuf.Pixbuf): { r: number; g: number; b: number }[] {
  const pixels = pixbuf.get_pixels()
  const width = pixbuf.get_width()
  const height = pixbuf.get_height()
  const channels = pixbuf.get_n_channels()
  const rowstride = pixbuf.get_rowstride()
  const step = Math.max(1, Math.floor(Math.min(width, height) / 28))
  const buckets = new Map<string, CuboColor>()
  let total = 0

  for (let y = 0; y < height; y += step) {
    const row = y * rowstride
    for (let x = 0; x < width; x += step) {
      const i = row + x * channels
      const r = pixels[i]
      const g = pixels[i + 1]
      const b = pixels[i + 2]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const chroma = max - min // 0..255, proxy perceptual de croma (HCT-lite)
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b

      total += 1
      // Descarta casi-negro, casi-blanco y casi-gris; el resto SÍ compite,
      // incluidos colores oscuros y saturados (Samsung sí los elige de semilla).
      if (lum < 14 || lum > 236 || chroma < 16) continue

      const key = `${r >> 5},${g >> 5},${b >> 5}`
      const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, chroma: 0, count: 0 }
      bucket.r += r
      bucket.g += g
      bucket.b += b
      bucket.chroma += chroma
      bucket.count += 1
      buckets.set(key, bucket)
    }
  }

  const TARGET_CHROMA = 48
  const puntuados: { r: number; g: number; b: number; score: number }[] = []
  for (const bucket of buckets.values()) {
    const proportion = total > 0 ? bucket.count / total : 0
    const chroma = (bucket.chroma / bucket.count) / 255 * 100 // 0..100
    if (chroma < 5) continue
    const proportionScore = proportion * 100 * 0.7
    const chromaScore = chroma < TARGET_CHROMA
      ? (chroma - TARGET_CHROMA) * 0.1
      : (chroma - TARGET_CHROMA) * 0.3
    puntuados.push({
      r: Math.round(bucket.r / bucket.count),
      g: Math.round(bucket.g / bucket.count),
      b: Math.round(bucket.b / bucket.count),
      score: proportionScore + chromaScore,
    })
  }
  return puntuados.sort((x, y) => y.score - x.score)
}

// Elección del color de la barra: la de la librería `Palette` de Android (muestra «vibrante») con
// 32 muestras y la saturación pesando más que la luminosidad, que es la variante que más acierta
// lo que elige One UI (unas 30 de 38 canciones; con los valores de fábrica, menos). Su filtro descarta casi blanco, casi negro y los
// **tonos de piel**: por eso una foto de una persona sobre blanco sale sin color.
const MAX_MUESTRAS = 32
/** Saturación mínima, y luminosidad [mínima, ideal, máxima] de cada objetivo, por preferencia. */
const SATURACION_MIN = 0.35
const OBJETIVOS = [[0.3, 0.5, 0.7], [0.55, 0.74, 1], [0, 0.26, 0.45]]
/** Parte de la carátula desde la que un tono tiene preferencia. Los menores solo cuentan si no hay
 * otro: unos píxeles dorados de un mechón (0,07 %) ganaban a todo un cielo rosa, pero en una portada
 * negra un detalle así de pequeño sí es el color que elige One UI. Subirlo pierde aciertos. */
const PRESENCIA_MIN = 0.001
/** Parte de la carátula con algo de tinte a partir de la cual no es gris del todo. */
const TINTE_MIN = 0.05

type Tono = { rgb: RGB; n: number }

function esColorUtil(rgb: RGB): boolean {
  const [h, s, l] = rgbToHsl(rgb)
  const piel = h >= 10 / 360 && h <= 37 / 360 && s <= 0.82
  return l > 0.05 && l < 0.95 && !piel
}

/** Corte por mediana: parte siempre la caja de más volumen, hasta `MAX_MUESTRAS`. */
function muestrasPixbuf(pixbuf: GdkPixbuf.Pixbuf): { muestras: Tono[]; tinte: number } {
  const pixels = pixbuf.get_pixels()
  const canales = pixbuf.get_n_channels()
  const fila = pixbuf.get_rowstride()
  // 5 bits por canal, como `Palette`.
  const cuenta = new Map<number, number>()
  for (let y = 0; y < pixbuf.get_height(); y++) {
    for (let x = 0; x < pixbuf.get_width(); x++) {
      const i = y * fila + x * canales
      const clave = ((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3)
      cuenta.set(clave, (cuenta.get(clave) ?? 0) + 1)
    }
  }
  const tonos: Tono[] = []
  for (const [clave, n] of cuenta) {
    const rgb: RGB = [(clave >> 10) << 3, ((clave >> 5) & 31) << 3, (clave & 31) << 3]
    if (esColorUtil(rgb)) tonos.push({ rgb, n })
  }
  const tenidos = tonos.reduce((suma, { rgb, n }) => (Math.max(...rgb) - Math.min(...rgb) >= 16 ? suma + n : suma), 0)
  const tinte = tenidos / (pixbuf.get_width() * pixbuf.get_height())
  if (tonos.length <= MAX_MUESTRAS) return { muestras: tonos, tinte }

  const crearCaja = (dentro: Tono[]) => {
    const lados = [0, 1, 2].map((c) => {
      let min = 255, max = 0
      for (const t of dentro) { min = Math.min(min, t.rgb[c]); max = Math.max(max, t.rgb[c]) }
      return (max - min) / 8 + 1
    })
    return { dentro, lados, volumen: lados[0] * lados[1] * lados[2] }
  }
  const cajas = [crearCaja(tonos)]
  while (cajas.length < MAX_MUESTRAS) {
    cajas.sort((a, b) => b.volumen - a.volumen)
    const { dentro, lados } = cajas[0]
    if (dentro.length < 2) break
    const eje = lados.indexOf(Math.max(...lados))
    dentro.sort((a, b) => a.rgb[eje] - b.rgb[eje])
    const mitad = dentro.reduce((suma, t) => suma + t.n, 0) / 2
    let corte = 0
    for (let suma = 0; corte < dentro.length - 1 && suma < mitad; corte++) suma += dentro[corte].n
    cajas.splice(0, 1, crearCaja(dentro.slice(0, corte)), crearCaja(dentro.slice(corte)))
  }
  const muestras = cajas.map(({ dentro }) => {
    const n = dentro.reduce((suma, t) => suma + t.n, 0)
    const media = (c: number) => Math.round(dentro.reduce((suma, t) => suma + t.rgb[c] * t.n, 0) / n)
    return { rgb: [media(0), media(1), media(2)] as RGB, n }
  }).filter((t) => esColorUtil(t.rgb))
  return { muestras, tinte }
}

/** El color vivo de la carátula. Sin ninguno, el tono que más ocupa, como One UI; si ese es un
 * gris neutro, su tono es 0°, o sea rojo. Una carátula gris de verdad, sin tinte en ninguna
 * parte, da gris puro (azul marino en la barra). */
export function dominantPixbufColor(pixbuf: GdkPixbuf.Pixbuf): RGB {
  const { muestras, tinte } = muestrasPixbuf(pixbuf)
  const masComun = Math.max(...muestras.map((t) => t.n))
  for (const minimo of [PRESENCIA_MIN * pixbuf.get_width() * pixbuf.get_height(), 0]) {
    for (const [min, ideal, max] of OBJETIVOS) {
      let mejor: RGB | null = null
      let puntos = -1
      for (const { rgb, n } of muestras) {
        const [, s, l] = rgbToHsl(rgb)
        if (n < minimo || s < SATURACION_MIN || l < min || l > max) continue
        const p = 0.52 * s + 0.24 * (1 - Math.abs(l - ideal)) + 0.24 * (n / masComun)
        if (p > puntos) { puntos = p; mejor = rgb }
      }
      if (mejor) return mejor
    }
  }
  if (muestras.length === 0 || tinte < TINTE_MIN) return [128, 128, 128]
  const { rgb } = muestras.reduce((mayor, t) => (t.n > mayor.n ? t : mayor))
  return rgbToHsl(rgb)[1] < 0.02 ? [136, 128, 128] : rgb
}

/** Hasta `n` colores representativos DISTINTOS de la imagen, el dominante primero.
 * Un color entra si su tono dista de los ya elegidos o su luminosidad es claramente
 * otra: sin eso salen cuatro variantes del mismo rojo. Puede devolver menos de `n`
 * (portada casi monocroma) e incluso ninguno (portada gris). */
export function paletaPixbuf(pixbuf: GdkPixbuf.Pixbuf, n: number): RGB[] {
  const elegidos: { rgb: RGB; h: number; l: number }[] = []
  for (const cubo of cubosPuntuados(pixbuf)) {
    if (elegidos.length >= n) break
    const rgb: RGB = [cubo.r, cubo.g, cubo.b]
    const [h, , l] = rgbToHsl(rgb)
    const distinto = elegidos.every((e) => {
      const dh = Math.abs(h - e.h)
      return Math.min(dh, 1 - dh) >= 0.06 || Math.abs(l - e.l) >= 0.25
    })
    if (distinto) elegidos.push({ rgb, h, l })
  }
  return elegidos.map((e) => e.rgb)
}

// Semilla por RUTA de carátula, memorizada: la tarjeta de Orion se reconstruye en
// cada cambio de estado del reproductor, y decodificar la imagen en cada una sería
// trabajo repetido para el mismo resultado. La ruta cambia con la pista. La comparten
// Orion y el reproductor de Quick Settings: la misma pista solo se lee una vez.
const semillaPorRuta = new Map<string, string>()
const MAX_SEMILLAS = 32

// Lado de la lectura reducida para sacar color: 160 px sobran (`Palette` trabaja con 112) y el
// pixbuf pasa de 1,2 MB a 77 KB. No ahorra tiempo (gdk-pixbuf decodifica entera y luego escala);
// lo que se ahorra es RAM, que en GJS no se libera hasta que pasa el GC.
const LADO_MUESTREO = 160

function leerParaMuestrear(ruta: string): GdkPixbuf.Pixbuf {
  return GdkPixbuf.Pixbuf.new_from_file_at_scale(ruta, LADO_MUESTREO, LADO_MUESTREO, true)
}

/** Semilla (`rgb(...)`) de la carátula en `ruta`, o el acento por defecto si no se puede leer. */
export function semillaDeCaratula(ruta: string): string {
  const cacheada = semillaPorRuta.get(ruta)
  if (cacheada) return cacheada
  let semilla = ACENTO_MEDIA_PREDETERMINADO
  try { semilla = rgbToCss(dominantPixbufColor(leerParaMuestrear(ruta))) } catch (_) {}
  if (semillaPorRuta.size >= MAX_SEMILLAS) semillaPorRuta.delete(semillaPorRuta.keys().next().value!)
  semillaPorRuta.set(ruta, semilla)
  return semilla
}

const paletaPorRuta = new Map<string, RGB[]>()

/** Paleta (hasta `n` colores, vacía si no se puede leer) de la carátula en `ruta`,
 * memorizada por ruta como la semilla, y con la misma lectura reducida. */
export function paletaDeCaratula(ruta: string, n: number): RGB[] {
  const clave = `${n}:${ruta}`
  const cacheada = paletaPorRuta.get(clave)
  if (cacheada) return cacheada
  let paleta: RGB[] = []
  try { paleta = paletaPixbuf(leerParaMuestrear(ruta), n) } catch (_) {}
  if (paletaPorRuta.size >= MAX_SEMILLAS) paletaPorRuta.delete(paletaPorRuta.keys().next().value!)
  paletaPorRuta.set(clave, paleta)
  return paleta
}
