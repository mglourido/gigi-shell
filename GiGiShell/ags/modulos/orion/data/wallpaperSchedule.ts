// modulos/orion/data/wallpaperSchedule.ts
//
// Modelo de las franjas horarias y los grupos de fondos, y las consultas que la
// UI de Orion necesita para PINTARLOS. Puro: ni GTK, ni GLib, ni procesos.
//
// ⚠️ ESTO NO DECIDE QUÉ FONDO SE APLICA. Quien decide es
// `hypr/scripts/lib/seleccion_fondos.py`, y tiene que seguir siendo el único:
// la elección se dispara desde dos sitios (el arranque de la sesión, en bash y
// antes de que AGS exista, y el cambio de franja, desde AGS), así que dos
// implementaciones acabarían discrepando en silencio.
//
// Lo que sí se reimplementa aquí es la aritmética CÍCLICA de las franjas, y solo
// para enseñarla: qué franja rige ahora, qué variante de un grupo está vigente,
// si un fondo es apto. Es deliberado y acotado — la alternativa era lanzar un
// subproceso por tarjeta en cada repintado, y encima sin reactividad. El peor
// fallo posible por esta duplicación es una etiqueta equivocada, nunca un fondo
// equivocado. Si tocas la regla de vigencia, tócala en los dos sitios.
//
// EL MODELO, en corto (el porqué completo está en el .py):
//   * FRANJAS GLOBALES (día/tarde/noche, N libres): gobiernan los fondos
//     SUELTOS, que declaran en cuáles son aptos. Sin declaración: aptos siempre.
//   * LÍNEA DE 24 H PROPIA de cada GRUPO: gobierna sus variantes, y es
//     independiente de las globales. Cada tramo lleva una LISTA de fondos; si
//     hay varios, el motor sortea entre ellos.
//   * Un grupo es UNA entidad de cara al sorteo, y sus imágenes no compiten
//     además como fondos sueltos.
//   * Un tramo con `paths` vacío = "este grupo no sale a estas horas".
//
// Ambas listas se definen solo por el INICIO de cada entrada y llegan hasta el
// comienzo de la siguiente, envolviendo la medianoche.

// Puro también por dentro: `acentoCss.ts` no toca GTK (lo prueba Node).
import { ACENTOS, normalizarHexAcento } from "../../../servicios/fondos/acentoCss.ts"
import { normalizarAjustes, type Ajustes } from "../../../servicios/fondos/ajustesFondo.ts"

export const MINUTOS_DIA = 24 * 60

export interface Franja  { id: string; nombre: string; start: string }
export interface Tramo   { start: string; paths: string[] }
export interface Grupo   { id: string; nombre: string; tramos: Tramo[] }
/**
 * Lo que se guarda de cada fondo, suelto o dentro de un grupo. Todo opcional:
 * un campo ausente es el comportamiento de siempre, y una entrada sin ninguno
 * no se escribe.
 *   - `franjas`: en qué franjas globales sale. Solo tiene sentido para un fondo
 *     SUELTO (dentro de un grupo manda la línea del grupo), así que agrupar lo quita.
 *   - `sinEnfasis`: «Quitar enfatización»: este fondo deja el Shell con los
 *     colores de fábrica. Solo cuenta con «Enfatizar» encendido.
 *   - `acentos`: colores propios, uno por acento; `null` = el calculado. Mandan
 *     sobre los fijados a mano en Ajustes (son más específicos).
 *   - `imagen`: corrección de imagen (brillo, contraste…); `video`: velocidad,
 *     tope de fps y volumen. Solo lo que se aparta del neutro (`ajustesFondo.ts`);
 *     los aplica `preparar-fondo.py`, que los lee de aquí.
 * Los ajustes de énfasis SOBREVIVEN a agrupar y desagrupar: son del fichero, no
 * de su sitio en la rejilla.
 */
export interface AjusteFondo {
  franjas?: string[]
  sinEnfasis?: boolean
  acentos?: (string | null)[]
  imagen?: Ajustes
  video?: Ajustes
}

export interface WallpapersConfig {
  version: number
  franjas: Franja[]
  grupos:  Grupo[]
  fondos:  Record<string, AjusteFondo>
}

export const CONFIG_VACIA: WallpapersConfig = {
  version: 1, franjas: [], grupos: [], fondos: {},
}

/** Las tres de fábrica. Solo se escriben cuando el usuario estrena la función. */
export const FRANJAS_POR_DEFECTO: Franja[] = [
  { id: "dia",   nombre: "Día",   start: "07:00" },
  { id: "tarde", nombre: "Tarde", start: "18:30" },
  { id: "noche", nombre: "Noche", start: "21:30" },
]

// ── Horas ─────────────────────────────────────────────────────────────────────

/** "HH:MM" -> minutos del día, o null ante cualquier cosa mal formada. */
export function aMinutos(hhmm: unknown): number | null {
  if (typeof hhmm !== "string") return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
}

export function aHora(minutos: number): string {
  const m = ((Math.round(minutos) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

/**
 * Lo que el usuario teclea en un campo de hora -> "HH:MM", o null si no es una hora.
 *
 * Es más permisiva que `aMinutos` a propósito: se teclea `7`, `730`, `7.30` o
 * `7h30` más deprisa que `07:30`, y rechazarlo obligaba a escribir los dos puntos.
 * Lo que se GUARDA es siempre el formato normalizado, nunca lo tecleado.
 */
export function normalizarHora(texto: string): string | null {
  const m = /^(\d{1,2})(?:[:.hH]?(\d{2}))?$/.exec(texto.trim())
  if (!m) return null
  const min = aMinutos(`${m[1]}:${m[2] ?? "00"}`)
  return min === null ? null : aHora(min)
}

/**
 * Hora con la que proponer un tramo nuevo: el centro del hueco más largo entre los
 * inicios que ya hay (la línea es cíclica), redondeado a 5 min y sin chocar con
 * ninguno. Dos tramos a la misma hora dejarían uno inalcanzable sin ningún error.
 */
export function horaParaTramoNuevo(inicios: number[]): number {
  const ord = [...new Set(inicios)].sort((a, b) => a - b)
  if (ord.length === 0) return 0
  let mejor = { desde: ord[0], largo: 0 }
  ord.forEach((desde, i) => {
    const hasta = ord[(i + 1) % ord.length]
    const largo = ((hasta - desde + MINUTOS_DIA) % MINUTOS_DIA) || MINUTOS_DIA
    if (largo > mejor.largo) mejor = { desde, largo }
  })
  let m = (Math.round((mejor.desde + mejor.largo / 2) / 5) * 5) % MINUTOS_DIA
  for (let i = 0; i < MINUTOS_DIA / 5 && ord.includes(m); i++) m = (m + 5) % MINUTOS_DIA
  return m
}

/** Momento del día de una hora, solo para escoger el icono del tramo. */
export function fasePorHora(minutos: number): "dia" | "tarde" | "noche" {
  const h = (((minutos % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA) / 60
  return h >= 6 && h < 17 ? "dia" : h >= 17 && h < 20 ? "tarde" : "noche"
}

export interface PlantillaTramos { nombre: string; inicios: string[] }

/**
 * Repartos de 24 h que se ofrecen al abrir un grupo recién creado (un solo tramo).
 * Los dos primeros son de fábrica; el tercero sale de las franjas globales del
 * usuario y solo se ofrece si difiere de ellos (si no, sería un botón repetido).
 */
export function plantillasDeTramos(cfg: WallpapersConfig): PlantillaTramos[] {
  const lista: PlantillaTramos[] = [
    { nombre: "Día y noche", inicios: ["07:00", "20:00"] },
    { nombre: "Día, tarde y noche", inicios: FRANJAS_POR_DEFECTO.map(f => f.start) },
  ]
  const propios = [...cfg.franjas]
    .map(f => aMinutos(f.start))
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b)
    .map(aHora)
  const clave = (l: string[]) => l.join("|")
  if (propios.length >= 2 && !lista.some(p => clave(p.inicios) === clave(propios))) {
    lista.push({ nombre: "Como mis franjas", inicios: propios })
  }
  return lista
}

/** Minutos del día de una fecha, en hora LOCAL: "de noche" es hora de reloj. */
export function minutosDe(fecha: Date): number {
  return fecha.getHours() * 60 + fecha.getMinutes()
}

/**
 * De una lista cíclica de entradas con `start`, la vigente a `ahora`.
 *
 * Antes del primer inicio del día manda la ÚLTIMA: es la que viene de ayer. Sin
 * esa vuelta, a las 00:30 con la primera franja a las 07:00 no regiría ninguna
 * — el caso que se olvida al escribir esto a mano.
 */
export function vigente<T extends { start: string }>(entradas: T[], ahora: number): T | null {
  const validas = entradas
    .map(e => ({ e, min: aMinutos(e.start) }))
    .filter((x): x is { e: T; min: number } => x.min !== null)
    .sort((a, b) => a.min - b.min)
  if (validas.length === 0) return null
  let elegida = validas[validas.length - 1].e
  for (const { e, min } of validas) {
    if (min <= ahora) elegida = e
    else break
  }
  return elegida
}

// ── Consultas ─────────────────────────────────────────────────────────────────

export function franjaActual(cfg: WallpapersConfig, ahora: number): Franja | null {
  return vigente(cfg.franjas ?? [], ahora)
}

/** Toda ruta que pertenece a algún grupo: no compite como fondo suelto. */
export function rutasAgrupadas(cfg: WallpapersConfig): Set<string> {
  const dentro = new Set<string>()
  for (const g of cfg.grupos ?? [])
    for (const t of g.tramos ?? [])
      for (const p of t.paths ?? []) dentro.add(p)
  return dentro
}

export function grupoDe(cfg: WallpapersConfig, path: string): Grupo | null {
  return (cfg.grupos ?? []).find(g =>
    (g.tramos ?? []).some(t => (t.paths ?? []).includes(path))) ?? null
}

/**
 * ¿Es apto este fondo suelto a esta hora? Sin franjas globales, sin declaración
 * o con la lista vacía: apto siempre. El default permisivo evita que un fondo
 * recién copiado a la carpeta quede invisible sin que nadie lo pida.
 */
export function esApto(cfg: WallpapersConfig, path: string, ahora: number): boolean {
  const actual = franjaActual(cfg, ahora)
  if (!actual) return true
  const declaradas = cfg.fondos?.[path]?.franjas
  if (!Array.isArray(declaradas) || declaradas.length === 0) return true
  return declaradas.includes(actual.id)
}

/** Rutas que un grupo ofrece a esta hora. Vacío = no sale ahora. */
export function tramoVigente(grupo: Grupo, ahora: number): string[] {
  return vigente(grupo.tramos ?? [], ahora)?.paths ?? []
}

/**
 * La imagen con la que representar un grupo en la rejilla: la de su tramo
 * vigente. Si ahora no sale, se enseña la primera que tenga, para que la tarjeta
 * no aparezca vacía — el estado "ahora no sale" se comunica atenuándola, no
 * dejándola en blanco.
 */
export function portadaGrupo(grupo: Grupo, ahora: number): string | null {
  const activo = tramoVigente(grupo, ahora)
  if (activo.length > 0) return activo[0]
  for (const t of grupo.tramos ?? []) if ((t.paths ?? []).length > 0) return t.paths[0]
  return null
}

export function variantesDe(grupo: Grupo): string[] {
  const vistas: string[] = []
  for (const t of grupo.tramos ?? [])
    for (const p of t.paths ?? []) if (!vistas.includes(p)) vistas.push(p)
  return vistas
}

// ── La rejilla ────────────────────────────────────────────────────────────────

export type Entidad =
  | { tipo: "grupo"; grupo: Grupo; portada: string | null; activo: boolean }
  | { tipo: "fondo"; path: string; activo: boolean }

/**
 * Lo que se pinta en la rejilla de Orion: un grupo es UNA tarjeta, y sus
 * imágenes no aparecen además sueltas. `activo` = sale a esta hora, y es lo que
 * la UI atenúa.
 */
export function entidades(
  cfg: WallpapersConfig, disponibles: string[], ahora: number,
): Entidad[] {
  const agrupadas = rutasAgrupadas(cfg)
  const existe = new Set(disponibles)
  const salida: Entidad[] = []

  for (const grupo of cfg.grupos ?? []) {
    const activas = tramoVigente(grupo, ahora).filter(p => existe.has(p))
    salida.push({
      tipo: "grupo",
      grupo,
      portada: portadaGrupo(grupo, ahora),
      activo: activas.length > 0,
    })
  }
  for (const path of disponibles) {
    if (agrupadas.has(path)) continue
    salida.push({ tipo: "fondo", path, activo: esApto(cfg, path, ahora) })
  }
  return salida
}

// ── Próximo límite ────────────────────────────────────────────────────────────

/**
 * Todos los instantes del día en que la decisión (o esta vista) puede cambiar.
 *
 * NO existe aquí el "próximo cambio": esa cuenta atrás depende de QUÉ fondo hay
 * puesto (con un grupo mandan solo sus tramos; con un fondo suelto, solo las
 * franjas globales) y es la que arma el temporizador del planificador, así que
 * vive donde vive la decisión — `proximo_cambio` en `seleccion_fondos.py`.
 * Duplicarla aquí sería una segunda cuenta atrás capaz de discrepar de la que de
 * verdad se usa.
 */
export function limites(cfg: WallpapersConfig): number[] {
  const marcas = new Set<number>()
  for (const f of cfg.franjas ?? []) {
    const m = aMinutos(f.start); if (m !== null) marcas.add(m)
  }
  for (const g of cfg.grupos ?? [])
    for (const t of g.tramos ?? []) {
      const m = aMinutos(t.start); if (m !== null) marcas.add(m)
    }
  return [...marcas].sort((a, b) => a - b)
}


// ── Edición ───────────────────────────────────────────────────────────────────

/**
 * Normaliza lo que se lee del disco. El fichero lo escribe Orion, pero también
 * puede editarlo el usuario a mano o venir de otra máquina: nada de aquí abajo
 * puede lanzar ante una clave ausente o de tipo raro, y lo inservible se cae en
 * vez de contaminar la config.
 */
export function normalizar(bruto: unknown): WallpapersConfig {
  const cfg = (bruto ?? {}) as Partial<WallpapersConfig>
  const franjas: Franja[] = []
  for (const f of Array.isArray(cfg.franjas) ? cfg.franjas : []) {
    if (!f || typeof f !== "object") continue
    const { id, start } = f as Franja
    if (typeof id !== "string" || !id || aMinutos(start) === null) continue
    if (franjas.some(x => x.id === id)) continue
    franjas.push({ id, nombre: typeof (f as Franja).nombre === "string" ? (f as Franja).nombre : id, start })
  }

  const grupos: Grupo[] = []
  for (const g of Array.isArray(cfg.grupos) ? cfg.grupos : []) {
    if (!g || typeof g !== "object") continue
    const { id } = g as Grupo
    if (typeof id !== "string" || !id) continue
    if (grupos.some(x => x.id === id)) continue
    const tramos: Tramo[] = []
    for (const t of Array.isArray((g as Grupo).tramos) ? (g as Grupo).tramos : []) {
      if (!t || typeof t !== "object" || aMinutos((t as Tramo).start) === null) continue
      const paths = (Array.isArray((t as Tramo).paths) ? (t as Tramo).paths : [])
        .filter((p): p is string => typeof p === "string")
      tramos.push({ start: (t as Tramo).start, paths })
    }
    tramos.sort((a, b) => (aMinutos(a.start)! - aMinutos(b.start)!))
    grupos.push({ id, nombre: typeof (g as Grupo).nombre === "string" ? (g as Grupo).nombre : id, tramos })
  }

  const fondos: Record<string, AjusteFondo> = {}
  const bruteFondos = (cfg.fondos && typeof cfg.fondos === "object") ? cfg.fondos : {}
  const idsValidos = new Set(franjas.map(f => f.id))
  for (const [path, bruto] of Object.entries(bruteFondos)) {
    if (!bruto || typeof bruto !== "object") continue
    const ajuste: AjusteFondo = {}
    const lista = (bruto as AjusteFondo).franjas
    if (Array.isArray(lista)) {
      // Una franja borrada deja referencias huérfanas; se limpian al leer para que
      // un fondo no quede apto "para una franja que ya no existe", que en la
      // práctica lo dejaría fuera de la selección para siempre.
      const franjasFondo = lista.filter(x => typeof x === "string" && idsValidos.has(x))
      if (franjasFondo.length > 0) ajuste.franjas = franjasFondo
    }
    if ((bruto as AjusteFondo).sinEnfasis === true) ajuste.sinEnfasis = true
    const acentos = normalizarAcentosFondo((bruto as AjusteFondo).acentos)
    if (acentos !== null) ajuste.acentos = acentos
    const imagen = normalizarAjustes("imagen", (bruto as AjusteFondo).imagen)
    if (imagen !== null) ajuste.imagen = imagen
    const video = normalizarAjustes("video", (bruto as AjusteFondo).video)
    if (video !== null) ajuste.video = video
    if (Object.keys(ajuste).length > 0) fondos[path] = ajuste
  }

  return { version: 1, franjas, grupos, fondos }
}

/**
 * Los colores propios de un fondo: siempre `ACENTOS` huecos, cada uno un hex
 * válido o `null`. Sin ninguno puesto devuelve `null` (no se guarda la clave).
 * El hex se valida con la misma frontera que la salida del extractor: acaba
 * dentro de una hoja de estilo y el fichero se puede editar a mano.
 */
export function normalizarAcentosFondo(valor: unknown): (string | null)[] | null {
  if (!Array.isArray(valor)) return null
  const lista = Array.from({ length: ACENTOS }, (_, i) => normalizarHexAcento(valor[i]))
  return lista.some(c => c !== null) ? lista : null
}

/**
 * `fondos` sin las franjas de esa ruta, conservando el resto de su entrada. Se
 * usa al meter un fondo en un grupo: su aptitud por franjas globales deja de
 * tener sentido (manda la línea del grupo), pero su énfasis sigue siendo suyo.
 */
export function sinFranjasDe(fondos: Record<string, AjusteFondo>, path: string): Record<string, AjusteFondo> {
  const entrada = fondos[path]
  if (!entrada?.franjas) return fondos
  const { franjas: _, ...resto } = entrada
  const salida = { ...fondos }
  if (Object.keys(resto).length > 0) salida[path] = resto
  else delete salida[path]
  return salida
}

/** `fondos` con la entrada de esa ruta retocada; una entrada que se queda vacía se quita. */
export function conAjusteDe(
  fondos: Record<string, AjusteFondo>, path: string, patch: Partial<AjusteFondo>,
): Record<string, AjusteFondo> {
  const entrada: AjusteFondo = { ...fondos[path], ...patch }
  for (const k of Object.keys(entrada) as (keyof AjusteFondo)[]) {
    if (entrada[k] === undefined) delete entrada[k]
  }
  const salida = { ...fondos }
  if (Object.keys(entrada).length > 0) salida[path] = entrada
  else delete salida[path]
  return salida
}

/**
 * Qué fondos han cambiado de sitio: ruta vieja → ruta nueva. Recibe ruta → huella (tamaño y fecha
 * exacta, que mover un fichero conserva). El nombre no cuenta: en dos carpetas puede haber fondos
 * distintos que se llamen igual. Con la huella repetida no se empareja: heredar los ajustes de otro
 * fondo sería peor que perderlos.
 */
export function rutasMovidas(antes: Record<string, string>, ahora: Record<string, string>): Map<string, string> {
  const porHuella = (rutas: string[], de: Record<string, string>) => {
    const m = new Map<string, string[]>()
    for (const r of rutas) m.set(de[r], [...(m.get(de[r]) ?? []), r])
    return m
  }
  // Solo lo que ya no está donde estaba y lo que ha aparecido (también encima de otro fondo).
  const cambiaron = (a: Record<string, string>, b: Record<string, string>) =>
    Object.keys(a).filter(p => a[p] !== b[p])
  const nuevas = porHuella(cambiaron(ahora, antes), ahora)
  const mapa = new Map<string, string>()
  for (const [huella, viejas] of porHuella(cambiaron(antes, ahora), antes)) {
    const destino = nuevas.get(huella)
    if (viejas.length === 1 && destino?.length === 1) mapa.set(viejas[0], destino[0])
  }
  return mapa
}

/** Todas las rutas que nombra la config. */
export function rutasDeConfig(cfg: WallpapersConfig): string[] {
  return [...Object.keys(cfg.fondos), ...rutasAgrupadas(cfg)]
}

/** La config con las rutas cambiadas según `mapa`: grupo, franjas y ajustes siguen al fichero. */
export function conRutasMovidas(cfg: WallpapersConfig, mapa: Map<string, string>): WallpapersConfig {
  const de = (p: string) => mapa.get(p) ?? p
  return {
    ...cfg,
    grupos: cfg.grupos.map(g => ({ ...g, tramos: g.tramos.map(t => ({ ...t, paths: [...new Set(t.paths.map(de))] })) })),
    // Los movidos al final: si uno ha caído encima de otro fondo, mandan sus ajustes.
    fondos: Object.fromEntries(Object.entries(cfg.fondos)
      .sort(([a], [b]) => Number(mapa.has(a)) - Number(mapa.has(b)))
      .map(([p, a]) => [de(p), a])),
  }
}

/** Ids cortos y estables; no se enseñan, solo enlazan grupos y franjas. */
export function nuevoId(prefijo: string, existentes: string[]): string {
  let n = 1
  while (existentes.includes(`${prefijo}${n}`)) n++
  return `${prefijo}${n}`
}

/**
 * Quita una ruta de todos los tramos de todos los grupos, y borra los grupos que
 * se queden sin ninguna imagen: un grupo vacío no es una entidad que se pueda
 * elegir, solo una tarjeta muerta en la rejilla. Se ejecuta al sacar un fondo de
 * un grupo y al crear un grupo con él (para que no quede en otro).
 *
 * De su entrada en `fondos` solo caen las franjas: el énfasis y los colores son
 * del fichero y siguen con él (ver `AjusteFondo`).
 */
export function sinRuta(cfg: WallpapersConfig, path: string): WallpapersConfig {
  const grupos = cfg.grupos
    .map(g => ({ ...g, tramos: g.tramos.map(t => ({ ...t, paths: t.paths.filter(p => p !== path) })) }))
    .filter(g => g.tramos.some(t => t.paths.length > 0))
  return { ...cfg, grupos, fondos: sinFranjasDe(cfg.fondos, path) }
}
