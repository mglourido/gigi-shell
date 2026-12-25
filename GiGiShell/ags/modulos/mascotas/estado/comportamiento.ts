// Qué hace la mascota y cuándo: lógica pura, sin GTK. Cada gesto es una fila de
// assets/lagarto.png con la duración de cada fotograma en assets/lagarto.json.
// `avanzar` pasa al fotograma siguiente y dice cuánto dura: quien la llama puede
// dormir justo ese rato, así que un lagarto quieto apenas despierta al shell.
// `azar` se inyecta para poder probar las ramas aleatorias.
export type Gesto = "andar" | "quieto" | "cola" | "lengua" | "bajar" | "subir"
  | "manotea" | "medioManoteo" | "colgado" | "arrastrado" | "agacharse" | "duerme"
export type Duraciones = Record<Gesto, readonly number[]>

export interface EstadoMascota {
  /** Borde izquierdo del cuerpo, en px lógicos. */
  x: number
  direccion: 1 | -1
  gesto: Gesto
  fotograma: number
  /** Gestos ya decididos que siguen al actual. */
  pendientes: Gesto[]
  /** Cuánto se alarga cada mirada del rato quieto en curso (1 = rápido). */
  ritmo: number
  /** Lo están arrastrando con el ratón. */
  sujeto: boolean
}

export interface Entorno {
  minX: number
  maxX: number
  /** Lado de una celda del dibujo, en px lógicos. */
  celda: number
}

/** Ancho del cuerpo en celdas, con la cola enrollada. */
export const CELDAS_CUERPO = 35
// Las patas apoyadas retroceden 10 celdas por ciclo de 8 fotogramas: avanzar otra
// cosa por fotograma haría que patinaran sobre la barra.
const CELDAS_POR_PASO = 10 / 8
const CELDAS_LENGUA = 20

const COLGANDO: readonly Gesto[] = ["bajar", "manotea", "medioManoteo", "colgado"]

export function estaColgado(gesto: Gesto): boolean {
  return gesto === "subir" || COLGANDO.includes(gesto)
}

function repetir(gesto: Gesto, veces: number): Gesto[] {
  return Array<Gesto>(veces).fill(gesto)
}

function entero(azar: () => number, min: number, max: number): number {
  return Math.floor(min + azar() * (max - min + 1))
}

/** Tranquilo mira despacio, y solo a veces deprisa. Recién descolgado o
 * soltado sigue alterado: mira deprisa siempre. */
function ritmoQuieto(anterior: Gesto, azar: () => number): number {
  return anterior === "subir" || anterior === "arrastrado" || azar() < 0.2 ? 1 : 2.2 + azar() * 1.6
}

function empezar(estado: EstadoMascota, gestos: Gesto[], azar: () => number = Math.random): void {
  if (gestos[0] === "quieto") estado.ritmo = ritmoQuieto(estado.gesto, azar)
  estado.gesto = gestos[0]
  estado.fotograma = 0
  estado.pendientes = gestos.slice(1)
}

/** Lo que hace una vez colgado, distinto en cada cuelgue: a veces no mueve las
 * manos, a veces media vuelta de brazos, una, una y media, varias… Salvo alguna
 * vez que se arrepiente, siempre descansa colgado: sin esa pausa se veía brusco. */
function ratoColgado(azar: () => number): Gesto[] {
  const suerte = azar()
  if (suerte < 0.1) return []
  if (suerte < 0.28) return repetir("colgado", entero(azar, 1, 2))
  const medias = suerte < 0.4 ? 1 : suerte < 0.58 ? 2 : suerte < 0.76 ? 3 : entero(azar, 4, 10)
  const gestos = repetir("manotea", Math.floor(medias / 2))
  if (medias % 2 === 1) gestos.push("medioManoteo")
  if (azar() < 0.35) gestos.unshift("colgado")
  gestos.push("colgado")
  return gestos
}

export function estadoInicial({ minX, maxX }: Entorno, azar: () => number = Math.random): EstadoMascota {
  return {
    x: minX + azar() * Math.max(0, maxX - minX),
    direccion: azar() < 0.5 ? -1 : 1,
    gesto: "quieto",
    fotograma: 0,
    pendientes: [],
    ritmo: ritmoQuieto("quieto", azar),
    sujeto: false,
  }
}

function decidir(estado: EstadoMascota, { minX, maxX, celda }: Entorno, azar: () => number): Gesto[] {
  // Entre dos cosas siempre hay una pausa: encadenarlas se ve mecánico.
  if (estado.gesto !== "quieto") return ["quieto"]

  const suerte = azar()
  if (suerte < 0.58 && maxX - minX > celda * CELDAS_POR_PASO) {
    // En un extremo solo puede volver; en medio, a veces cambia de idea.
    if (estado.x <= minX) estado.direccion = 1
    else if (estado.x >= maxX) estado.direccion = -1
    else if (azar() < 0.25) estado.direccion = estado.direccion === 1 ? -1 : 1
    return repetir("andar", entero(azar, 3, 16))
  }
  if (suerte < 0.72) return ["quieto"]
  if (suerte < 0.82) return ["cola"]
  if (suerte < 0.9) {
    const hueco = estado.direccion === 1 ? maxX - estado.x : estado.x - minX
    return [hueco >= CELDAS_LENGUA * celda ? "lengua" : "cola"]
  }
  if (suerte < 0.96) return ["bajar", ...ratoColgado(azar), "subir"]
  return ["agacharse", ...repetir("duerme", entero(azar, 5, 14)), "agacharse"]
}

/** Pasa al fotograma siguiente, MUTANDO el estado, y devuelve cuántos ms dura. */
export function avanzar(
  estado: EstadoMascota,
  duraciones: Duraciones,
  entorno: Entorno,
  azar: () => number = Math.random,
): number {
  let enExtremo = false
  if (estado.gesto === "andar") {
    const x = estado.x + estado.direccion * CELDAS_POR_PASO * entorno.celda
    estado.x = Math.min(entorno.maxX, Math.max(entorno.minX, x))
    enExtremo = estado.x !== x
  }
  if (enExtremo) empezar(estado, ["quieto"], azar)
  else if (++estado.fotograma >= duraciones[estado.gesto].length) {
    if (estado.sujeto) seguirSujeto(estado, azar)
    else empezar(estado, estado.pendientes.length > 0 ? estado.pendientes : decidir(estado, entorno, azar), azar)
  }
  const ms = duraciones[estado.gesto][estado.fotograma]
  // Un parpadeo a intervalos exactos delata el bucle.
  return estado.gesto === "quieto" && ms > 200 ? Math.round(ms * estado.ritmo * (0.6 + azar() * 0.9)) : ms
}

/** Siguiente gesto mientras lo arrastran. Colgado sigue colgado, manoteando solo
 * a ratos. */
function seguirSujeto(estado: EstadoMascota, azar: () => number): void {
  estado.fotograma = 0
  if (!COLGANDO.includes(estado.gesto)) estado.gesto = "arrastrado"
  else estado.gesto = azar() < 0.75 ? "manotea" : "colgado"
}

/** Lo cogen con el ratón: colgado se deja llevar; si no, patalea en el aire. */
export function agarrar(estado: EstadoMascota, azar: () => number = Math.random): void {
  estado.sujeto = true
  // A medio descolgarse termina de bajar: cortarlo se vería como un salto.
  if (estado.gesto !== "bajar") seguirSujeto(estado, azar)
}

/** Colgado aguanta otro rato corto y se recoge. No retoma lo que le quedaba: como
 * arrastrándolo esa cuenta no avanza, varios arrastres seguidos no acababan nunca. */
export function soltar(estado: EstadoMascota, azar: () => number = Math.random): void {
  estado.sujeto = false
  if (!COLGANDO.includes(estado.gesto)) empezar(estado, ["quieto"])
  else empezar(estado, [...ratoColgado(azar), "subir", "quieto"])
}

/** Un clic: lo cuelga; si ya cuelga, se recoge, descansa y sigue; si duerme, despierta. */
export function pulsar(estado: EstadoMascota, azar: () => number = Math.random): void {
  if (estado.gesto === "subir") return
  if (COLGANDO.includes(estado.gesto)) empezar(estado, ["subir", "quieto"])
  else if (estado.gesto === "duerme" || estado.gesto === "agacharse") empezar(estado, ["agacharse", "quieto"])
  // Termina solo y pronto: con 18 s, o sin límite, parecía averiado.
  else empezar(estado, ["bajar", ...ratoColgado(azar), "subir", "quieto"])
}
