// Qué hace la mascota y cuándo: lógica pura, sin GTK. Cada gesto es una fila de
// assets/lagarto.png con la duración de cada fotograma en assets/lagarto.json.
// `avanzar` pasa al fotograma siguiente y dice cuánto dura: quien la llama puede
// dormir justo ese rato, así que un lagarto quieto apenas despierta al shell.
// `azar` se inyecta para poder probar las ramas aleatorias.
export type Gesto = "andar" | "arranca" | "correr" | "frena" | "quieto" | "cola" | "lengua" | "bajar" | "subir" | "resbala"
  | "manotea" | "medioManoteo" | "colgado" | "arrastrado" | "agacharse" | "duerme"
  | "agachado" | "tiembla"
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
  /** Cuelgues seguidos a los que lo han obligado; se le pasa con el tiempo. */
  agobio: number
  /** Dura hasta que vuelve a estar quieto; mientras, no atiende a los clics. */
  asustado: boolean
}

export interface Entorno {
  minX: number
  maxX: number
  /** Lado de una celda del dibujo, en px lógicos. */
  celda: number
}

/** Ancho del cuerpo en celdas, con la cola enrollada. */
export const CELDAS_CUERPO = 35
// Celdas que avanza en cada fotograma: lo que retroceden las patas apoyadas en el
// dibujo (generar_lagarto.py). Con otro valor patinarían sobre la barra.
const PASO_ANDANDO = 10 / 8
const CELDAS_POR_PASO: Partial<Record<Gesto, number>> = {
  andar: PASO_ANDANDO, arranca: PASO_ANDANDO, correr: 16 / 8, frena: PASO_ANDANDO,
}
const CELDAS_CICLO_ANDAR = 10
const CELDAS_CICLO_CORRER = 16
const CELDAS_LENGUA = 20

const COLGANDO: readonly Gesto[] = ["bajar", "manotea", "medioManoteo", "colgado", "resbala"]

export function estaColgado(gesto: Gesto): boolean {
  return gesto === "subir" || COLGANDO.includes(gesto)
}

const AGACHADO: readonly Gesto[] = ["agacharse", "duerme", "agachado", "tiembla"]
const MS_OLVIDAR_CUELGUE = 12000

export function seDesplaza(gesto: Gesto): boolean {
  return CELDAS_POR_PASO[gesto] !== undefined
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
  if (gestos[0] === "quieto") {
    estado.ritmo = ritmoQuieto(estado.gesto, azar)
    estado.asustado = false
  }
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

/** Vuelve a la barra, aunque alguna vez se escurre y sigue colgado otro poco
 * antes de reintentarlo. Dos fallos como mucho, para que siempre acabe. */
function recogerse(azar: () => number): Gesto[] {
  const gestos: Gesto[] = []
  for (let fallos = 0; fallos < 2 && azar() < 0.22; fallos++) {
    gestos.push("resbala")
    if (azar() < 0.5) gestos.push("manotea")
    gestos.push("colgado")
  }
  return [...gestos, "subir"]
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
    agobio: 0,
    asustado: false,
  }
}

/** Una carrera, corta o larga, a veces a mitad de un paseo. Se ajusta al sitio que
 * tiene delante para frenar antes del borde; si no cabe ni una corta, `null`. */
function carrera(celdasLibres: number, azar: () => number): Gesto[] | null {
  const antes = azar() < 0.5 ? entero(azar, 1, 4) : 0
  const despues = azar() < 0.4 ? entero(azar, 1, 3) : 0
  const libres = celdasLibres - CELDAS_CICLO_ANDAR * (antes + despues + 2)
  const caben = Math.floor(libres / CELDAS_CICLO_CORRER)
  if (caben < 2) return null
  const zancadas = Math.min(caben, azar() < 0.5 ? entero(azar, 2, 7) : entero(azar, 8, 32))
  return [
    ...repetir("andar", antes), "arranca", ...repetir("correr", zancadas), "frena", ...repetir("andar", despues),
  ]
}

function decidir(estado: EstadoMascota, { minX, maxX, celda }: Entorno, azar: () => number): Gesto[] {
  // Entre dos cosas siempre hay una pausa: encadenarlas se ve mecánico.
  if (estado.gesto !== "quieto") return ["quieto"]

  const suerte = azar()
  if (suerte < 0.58 && maxX - minX > celda * PASO_ANDANDO) {
    // En un extremo solo puede volver; en medio, a veces cambia de idea.
    if (estado.x <= minX) estado.direccion = 1
    else if (estado.x >= maxX) estado.direccion = -1
    else if (azar() < 0.25) estado.direccion = estado.direccion === 1 ? -1 : 1
    const libre = estado.direccion === 1 ? maxX - estado.x : estado.x - minX
    const corriendo = azar() < 0.16 ? carrera(libre / celda, azar) : null
    return corriendo ?? repetir("andar", entero(azar, 3, 16))
  }
  if (suerte < 0.72) return ["quieto"]
  if (suerte < 0.82) return ["cola"]
  if (suerte < 0.9) {
    const hueco = estado.direccion === 1 ? maxX - estado.x : estado.x - minX
    return [hueco >= CELDAS_LENGUA * celda ? "lengua" : "cola"]
  }
  if (suerte < 0.96) return ["bajar", ...ratoColgado(azar), ...recogerse(azar)]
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
  const paso = CELDAS_POR_PASO[estado.gesto]
  if (paso !== undefined) {
    const x = estado.x + estado.direccion * paso * entorno.celda
    estado.x = Math.min(entorno.maxX, Math.max(entorno.minX, x))
    enExtremo = estado.x !== x
  }
  if (enExtremo) empezar(estado, ["quieto"], azar)
  else if (++estado.fotograma >= duraciones[estado.gesto].length) {
    if (estado.sujeto) seguirSujeto(estado, azar)
    else empezar(estado, estado.pendientes.length > 0 ? estado.pendientes : decidir(estado, entorno, azar), azar)
  }
  let ms = duraciones[estado.gesto][estado.fotograma]
  // Un parpadeo a intervalos exactos delata el bucle.
  if (estado.gesto === "quieto" && ms > 200) ms = Math.round(ms * estado.ritmo * (0.6 + azar() * 0.9))
  estado.agobio = Math.max(0, estado.agobio - ms / MS_OLVIDAR_CUELGUE)
  return ms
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
  // A media caída termina de bajar: cortarlo se vería como un salto.
  if (estado.gesto !== "bajar" && estado.gesto !== "resbala") seguirSujeto(estado, azar)
}

function temblar(azar: () => number): Gesto[] {
  return repetir("tiembla", entero(azar, 1, 4))
}

function agazaparse(azar: () => number): Gesto[] {
  return ["agacharse", ...temblar(azar), ...repetir("agachado", entero(azar, 1, 3)), "agacharse", "quieto"]
}

/** Colgado aguanta otro rato corto y se recoge. No retoma lo que le quedaba: como
 * arrastrándolo esa cuenta no avanza, varios arrastres seguidos no acababan nunca. */
export function soltar(estado: EstadoMascota, azar: () => number = Math.random): void {
  estado.sujeto = false
  // Asustado, que lo muevan no suele calmarlo.
  if (estado.asustado && azar() < 0.7) empezar(estado, agazaparse(azar))
  else if (!COLGANDO.includes(estado.gesto)) empezar(estado, ["quieto"])
  else empezar(estado, [...ratoColgado(azar), ...recogerse(azar), "quieto"])
}

/** Harto de que lo cuelguen: se agazapa temblando, huye hacia donde hay más sitio
 * o las dos cosas. Sin sitio para huir, se agazapa. */
function asustarse(estado: EstadoMascota, { minX, maxX, celda }: Entorno, azar: () => number): Gesto[] {
  const suerte = azar()
  const haciaDerecha = maxX - estado.x > estado.x - minX
  const libre = (haciaDerecha ? maxX - estado.x : estado.x - minX) / celda
  const caben = Math.floor((libre - CELDAS_CICLO_ANDAR) / CELDAS_CICLO_CORRER)
  if (suerte < 0.42 || caben < 2) return agazaparse(azar)

  estado.direccion = haciaDerecha ? 1 : -1
  // Sin arrancada: sale disparado.
  const huida: Gesto[] = [...repetir("correr", Math.min(caben, entero(azar, 4, 26))), "frena"]
  if (suerte < 0.72) return [...huida, "quieto"]
  if (suerte < 0.86) return ["agacharse", ...temblar(azar), "agacharse", ...huida, "quieto"]
  return [...huida, "agacharse", ...temblar(azar), "agachado", "agacharse", "quieto"]
}

/** Un clic: lo cuelga; si ya cuelga, se recoge, descansa y sigue; si está
 * agachado o dormido, se levanta. Colgarlo muchas veces seguidas lo asusta: nunca
 * las dos primeras y, desde ahí, cada vez más probable. */
export function pulsar(estado: EstadoMascota, entorno: Entorno, azar: () => number = Math.random): void {
  // Asustado no hace caso; y si ya está volviendo, o intentándolo, tampoco.
  if (estado.asustado || estado.gesto === "subir" || estado.gesto === "resbala") return
  if (COLGANDO.includes(estado.gesto)) return empezar(estado, [...recogerse(azar), "quieto"])
  if (AGACHADO.includes(estado.gesto)) return empezar(estado, ["agacharse", "quieto"])

  estado.agobio += 1
  if (estado.agobio > 2 && azar() < (estado.agobio - 1.3) * 0.45) {
    // Se queda más o menos nervioso: el siguiente susto no llega siempre igual.
    estado.agobio = azar() * 1.5
    estado.asustado = true
    return empezar(estado, asustarse(estado, entorno, azar))
  }
  // Termina solo y pronto: con 18 s, o sin límite, parecía averiado.
  empezar(estado, ["bajar", ...ratoColgado(azar), ...recogerse(azar), "quieto"])
}

/** Doble clic: se agacha un rato; si cuelga, primero vuelve a la barra. */
export function pulsarDoble(estado: EstadoMascota, azar: () => number = Math.random): void {
  if (estado.asustado) return
  if (AGACHADO.includes(estado.gesto)) return empezar(estado, ["agacharse", "quieto"])
  const agacharse: Gesto[] = ["agacharse", ...repetir("agachado", entero(azar, 2, 4)), "agacharse", "quieto"]
  if (estado.gesto === "subir") estado.pendientes = agacharse
  else empezar(estado, COLGANDO.includes(estado.gesto) ? ["subir", ...agacharse] : agacharse)
}
