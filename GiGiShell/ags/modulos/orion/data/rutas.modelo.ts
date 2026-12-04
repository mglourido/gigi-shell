// Lógica pura del explorador de rutas de Orion: teclear una ruta (`/…`, `~`,
// `~/…`) en el buscador lista lo que hay en ella. Sin GLib ni GTK a propósito,
// para poder probarla con `node --test`; la E/S (listar la carpeta, renombrar,
// mover a la papelera) está en `rutas.ts`.

/** Una entrada de una carpeta, tal como la devuelve el listado. */
export interface EntradaCarpeta {
  nombre: string
  carpeta: boolean
  /** Tiene algún bit de ejecución (solo importa en los ficheros). */
  ejecutable: boolean
  /** Segundos desde epoch. */
  mtime: number
}

/** La consulta es una ruta: empieza por `/`, es `~` o empieza por `~/`. */
export function esConsultaRuta(consulta: string): boolean {
  const q = consulta.trimStart()
  return q.startsWith("/") || q === "~" || q.startsWith("~/")
}

export interface RutaInterpretada {
  /** Carpeta que hay que listar, absoluta y sin barra final (salvo `/`). */
  carpeta: string
  /**
   * Lo escrito después de la última `/`, que filtra el contenido de `carpeta`.
   * Vacío cuando la ruta termina en `/` (o es `~`): se lista la carpeta entera.
   */
  prefijo: string
  /** Lo tecleado empezaba por `~`: al escribir rutas en el buscador se respeta. */
  conTilde: boolean
}

/**
 * Resuelve `.` y `..` y quita barras repetidas. `..` por encima de `/` se queda
 * en `/`, como en una terminal.
 */
export function canonizar(ruta: string): string {
  const partes: string[] = []
  for (const p of ruta.split("/")) {
    if (p === "" || p === ".") continue
    if (p === "..") partes.pop()
    else partes.push(p)
  }
  return "/" + partes.join("/")
}

/**
 * Parte la consulta en carpeta a listar + prefijo con el que filtrarla, como el
 * Tab de una terminal: `~/Descargas/jue` lista `~/Descargas` y se queda con lo
 * que empiece (o contenga) `jue`. Un último segmento `.` o `..` se toma como
 * carpeta completa, no como prefijo de ocultos.
 */
export function interpretarRuta(consulta: string, casa: string): RutaInterpretada | null {
  const q = consulta.trim()
  if (!esConsultaRuta(q)) return null
  const conTilde = q.startsWith("~")
  // `~` a secas es la carpeta de casa entera, igual que `~/`.
  const abs = q === "~" ? casa + "/" : conTilde ? casa + q.slice(1) : q
  const corte = abs.lastIndexOf("/")
  const ultimo = abs.slice(corte + 1)
  if (ultimo === "" || ultimo === "." || ultimo === "..") {
    return { carpeta: canonizar(abs), prefijo: "", conTilde }
  }
  return { carpeta: canonizar(abs.slice(0, corte)), prefijo: ultimo, conTilde }
}

/** `carpeta` + `nombre` sin duplicar la barra en la raíz. */
export function unirRuta(carpeta: string, nombre: string): string {
  return carpeta === "/" ? `/${nombre}` : `${carpeta}/${nombre}`
}

/** Carpeta que contiene `ruta` (`/` para lo que cuelga de la raíz). */
export function carpetaPadre(ruta: string): string {
  const i = ruta.lastIndexOf("/")
  return i <= 0 ? "/" : ruta.slice(0, i)
}

/** Último segmento de una ruta. */
export function nombreDeRuta(ruta: string): string {
  return ruta === "/" ? "/" : ruta.slice(ruta.lastIndexOf("/") + 1)
}

/**
 * Texto que se escribe en el buscador para ENTRAR en una carpeta: con barra
 * final (así se lista su contenido entero) y con `~` si el usuario venía
 * escribiendo así.
 */
export function rutaParaBuscador(abs: string, casa: string, conTilde: boolean): string {
  let r = abs
  if (conTilde && (abs === casa || abs.startsWith(casa + "/"))) r = "~" + abs.slice(casa.length)
  return r.endsWith("/") ? r : r + "/"
}

export interface Filtrado {
  visibles: EntradaCarpeta[]
  /** Cuántas casaban y se quedaron fuera por el tope. */
  restantes: number
}

/**
 * Filtra y ordena el contenido de una carpeta para pintarlo.
 *
 * - Los ocultos (nombre con `.` delante) solo salen si el prefijo empieza por
 *   `.`: `~/.con` enseña `.config`, `~/` no enseña los cien ocultos de casa.
 * - Con prefijo, sin distinguir mayúsculas: primero el nombre idéntico, luego
 *   los que EMPIEZAN por él y por último los que lo CONTIENEN. Una subsecuencia
 *   suelta no vale: en `/usr/bin` casaría con medio directorio.
 * - Dentro de cada grupo, carpetas antes que ficheros y orden alfabético
 *   natural (`img2` antes que `img10`).
 */
export function filtrarEntradas(entradas: EntradaCarpeta[], prefijo: string, max: number): Filtrado {
  const p = prefijo.toLowerCase()
  const verOcultos = prefijo.startsWith(".")
  const puntuadas: { e: EntradaCarpeta; rango: number }[] = []
  for (const e of entradas) {
    if (!verOcultos && e.nombre.startsWith(".")) continue
    const n = e.nombre.toLowerCase()
    let rango: number
    if (!p) rango = 3
    else if (e.nombre === prefijo) rango = 0
    else if (n === p) rango = 1
    else if (n.startsWith(p)) rango = 2
    else if (n.includes(p)) rango = 3
    else continue
    puntuadas.push({ e, rango })
  }
  puntuadas.sort((a, b) =>
    a.rango - b.rango
    || Number(b.e.carpeta) - Number(a.e.carpeta)
    || a.e.nombre.localeCompare(b.e.nombre, undefined, { numeric: true, sensitivity: "base" }),
  )
  const tope = Math.max(0, max)
  return {
    visibles: puntuadas.slice(0, tope).map(x => x.e),
    restantes: Math.max(0, puntuadas.length - tope),
  }
}

/**
 * Por qué un nombre nuevo no vale, o `null` si vale. Lo que se rechaza es lo
 * que el sistema de ficheros no admite como UN nombre (una `/` lo convertiría en
 * una ruta y movería el fichero a otra carpeta).
 */
export function validarNombre(nombre: string): string | null {
  if (!nombre.trim()) return "El nombre no puede estar vacío."
  if (nombre.includes("/")) return "El nombre no puede contener «/»."
  if (nombre.includes("\0")) return "El nombre contiene un carácter no válido."
  if (nombre === "." || nombre === "..") return "Ese nombre está reservado."
  if (new TextEncoder().encode(nombre).length > 255) return "El nombre es demasiado largo."
  return null
}

/**
 * Tramo del nombre que nace seleccionado al renombrar: la parte de antes de la
 * extensión en un fichero (`foto` de `foto.png`), para cambiarla sin tocar el
 * tipo; el nombre entero en una carpeta o en un fichero sin extensión. Un
 * oculto como `.bashrc` no tiene extensión: el punto es parte del nombre.
 */
export function tramoSeleccionado(nombre: string, esCarpeta: boolean): [number, number] {
  const punto = nombre.lastIndexOf(".")
  if (esCarpeta || punto <= 0) return [0, nombre.length]
  return [0, punto]
}

/**
 * Consulta que hay que dejar en el buscador después de renombrar o borrar
 * `vieja`: si lo tecleado está dentro de ella (o es ella), se cambia por
 * `nueva` —o, si se borró (`nueva` a `null`), por su carpeta padre—, para no
 * volver a una ruta que ya no existe. Cualquier otra consulta queda igual.
 */
export function consultaTrasCambio(
  consulta: string, vieja: string, nueva: string | null, casa: string,
): string {
  const q = consulta.trim()
  if (!esConsultaRuta(q)) return consulta
  const conTilde = q.startsWith("~")
  const abs = conTilde ? casa + q.slice(1) : q
  const conBarra = abs.endsWith("/")
  const limpia = canonizar(abs)
  if (limpia !== vieja && !limpia.startsWith(vieja + "/")) return consulta
  if (nueva === null) return rutaParaBuscador(carpetaPadre(vieja), casa, conTilde)
  const resultado = nueva + limpia.slice(vieja.length)
  return conBarra ? rutaParaBuscador(resultado, casa, conTilde) : quitarBarra(rutaParaBuscador(resultado, casa, conTilde))
}

function quitarBarra(r: string): string {
  return r.length > 1 && r.endsWith("/") ? r.slice(0, -1) : r
}
