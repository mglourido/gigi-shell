import cairo from "gi://cairo"
import type { RGB } from "../../../servicios/multimedia/colorCaratula"

// Ondas de la barra de progreso del reproductor. El modelo está MEDIDO sobre ~1.900
// fotogramas del reproductor de One UI (error de borde ~0,4 px): cinco capas rellenas, sin
// trazo ni degradado, que viajan hacia la cabeza bajo una envolvente común.
//
//   altura_i(x) = alto_i · envolvente(x) · (1 − cos 2π(x/longitud_i − t/PERIODO − i/5)) / 2
//
// Lo que no se ve en el código:
// - Todas comparten PERIODO y su desfase es de 1/5 exacto; como cada longitud es distinta,
//   cada capa va a su velocidad (longitud/PERIODO) y por eso se alcanzan y se cruzan.
// - Alto y longitud son FIJOS: nada late. Un lóbulo solo crece y mengua al recorrer la
//   envolvente. Al avanzar la canción tampoco se estiran: caben más lóbulos, y lo único que
//   escala con lo reproducido es la envolvente.
// - El color no cambia en el tiempo: los tonos que aparecen son la mezcla en cada cruce.

/** Segundos que tarda una capa en avanzar una longitud de onda: 82,7 fotogramas, suponiendo
 *  la captura a 60 fps (no había forma de confirmarlo). Subirlo las hace más lentas. */
const PERIODO = 1.38

/** Sobre los altos medidos en One UI: a escala 1 la onda mayor (8 px) se quedaba pequeña. A
 *  partir de ~1,7 pisa la línea del artista. */
const ALTURA = 1.6

/** De delante a atrás, en múltiplos del grosor de la barra. */
const CAPAS = [
  { longitud: 10.4, alto: 6 / 7 },
  { longitud: 12.2, alto: 8 / 7 },
  { longitud: 15.9, alto: 10 / 7 },
  { longitud: 22.8, alto: 12 / 7 },
  { longitud: 29.8, alto: 2 },
]

/** La envolvente acaba algo más allá de la cabeza, así que la onda se mete debajo del tirador. */
const SALIENTE = 1.14
/** Por debajo de este tramo (en grosores) la onda se aplana: al empezar la pista no cabe ni
 *  medio lóbulo y saldría un pico. No está medido, las capturas empiezan en 27. */
const TRAMO_COMPLETO = 15
/** Lo que la onda se mete bajo la barra, para que el antialiasing no deje una línea de aire. */
const SOLAPE = 0.5
/** Muestreo en px. La ruta va con Béziers: con `lineTo` cada muestra es una esquina visible,
 *  y más cuanto mayor sea la escala de la pantalla. */
const PASO = 3

const VUELTA = 2 * Math.PI

/**
 * Pinta las ondas sobre los `tramo` px reproducidos, apoyadas en `bordeBarra` (el borde superior
 * de la barra). Hay que llamarla ANTES de pintar la barra, que tapa el solape.
 *
 * `tonos` son los de `tonosDeAcento(...).ondas`, en el orden de CAPAS. `energia` (0..1) las
 * aplana contra la barra al pausar.
 */
export function pintarOndasProgreso(
  cr: any, tramo: number, bordeBarra: number, grosor: number,
  segundos: number, energia: number, tonos: RGB[],
): void {
  const base = bordeBarra + SOLAPE
  const fuerza = energia * Math.min(1, tramo / (TRAMO_COMPLETO * grosor))
  const pasos = Math.ceil(tramo / PASO)
  if (pasos < 2 || fuerza <= 0) return
  const dx = tramo / pasos

  // La envolvente es la misma para las cinco capas: se calcula una vez.
  const envolvente: number[] = []
  for (let n = 0; n <= pasos; n++) {
    envolvente.push(fuerza * Math.sin((Math.PI * n * dx) / (tramo + SALIENTE * grosor)) ** 1.6)
  }

  const trazar = (capa: number) => {
    const { longitud, alto } = CAPAS[capa]
    const fase = segundos / PERIODO + capa / CAPAS.length
    const y = envolvente.map((e, n) => base - (alto * ALTURA * grosor + SOLAPE) * e
      * (0.5 - 0.5 * Math.cos(VUELTA * ((n * dx) / (longitud * grosor) - fase))))
    cr.newPath()
    cr.moveTo(0, base)
    cr.lineTo(0, y[0])
    // Catmull-Rom → Bézier: pasa por todas las muestras con pendiente continua.
    for (let n = 0; n < pasos; n++) {
      cr.curveTo(
        (n + 1 / 3) * dx, y[n] + (y[n + 1] - y[Math.max(0, n - 1)]) / 6,
        (n + 2 / 3) * dx, y[n + 1] - (y[Math.min(pasos, n + 2)] - y[n]) / 6,
        (n + 1) * dx, y[n + 1],
      )
    }
    cr.lineTo(tramo, base)
    cr.closePath()
  }
  const color = (capa: number, alfa: number) => {
    const [r, g, b] = tonos[capa]
    cr.setSourceRGBA(r / 255, g / 255, b / 255, alfa)
  }

  cr.save()
  // La capa 3 aclara lo que tiene DEBAJO (color-dodge). El lienzo es transparente y no ve la
  // carátula: ahí un dodge pintaría su gris tal cual, así que sobre la carátula va como un velo
  // claro y el dodge de verdad se aplica solo donde pisa la capa 4.
  trazar(3)
  color(3, 0.3)
  cr.fill()
  trazar(4)
  color(4, 1)
  cr.fillPreserve()
  cr.save()
  cr.clip()
  trazar(3)
  cr.setOperator(cairo.Operator.COLOR_DODGE)
  // En One UI es 0,48; con los acentos apagados de aquí eso quemaba el cruce hasta el blanco.
  cr.setSourceRGBA(0.3, 0.3, 0.3, 1)
  cr.fill()
  cr.restore()

  trazar(2)
  color(2, 1)
  cr.fill()
  cr.setOperator(cairo.Operator.SCREEN)
  trazar(1)
  color(1, 1)
  cr.fill()
  trazar(0)
  color(0, 0.6)
  cr.fill()
  cr.restore()
}
