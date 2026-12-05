// Dónde está sonando lo que enseña un reproductor (Quick Settings y «Sonando» de
// Orion). Lógica PURA, sin GTK ni GLib, para probarla con `node --test`; la parte
// con efectos (consultar la Web API, leer la salida de audio) está en
// `dispositivoActual.ts`.
//
// Reglas (issue #330):
//   - Un reproductor MPRIS que no es Spotify suena en ESTE equipo: MPRIS es un bus
//     local, así que lo que lo publica corre aquí.
//   - Spotify puede estar mandando a OTRO aparato por Spotify Connect con el cliente
//     de escritorio de aquí reflejando la pista (su MPRIS sigue diciendo "Playing").
//     La autoridad es el dispositivo activo de la Web API:
//       · el cliente de este PC (su nombre es el hostname) → «Este PC»;
//       · un nombre que coincide con la salida de audio de este PC (unos cascos
//         Bluetooth que Spotify anuncia por su nombre) → «Este PC» también;
//       · cualquier otro → externo, con su nombre y el icono de su tipo.
//   - Spotify sin credenciales, o sin nada activo en la API → «Este PC» (es lo único
//     que se sabe: su MPRIS es local). Con credenciales y la respuesta aún en
//     camino → nada (`null`): pintar «Este PC» para cambiarlo a «iPhone» 200 ms
//     después sería un parpadeo que miente.

/** Dispositivo activo según `GET /me/player` (solo lo que se usa). */
export interface DispositivoConnect {
  nombre: string
  tipo: string
}

/**
 * Lo que sabe el lado con efectos sobre Spotify Connect:
 *   - `undefined`: aún sin respuesta (con credenciales);
 *   - `null`: no hay credenciales, la API no responde o no hay nada activo;
 *   - un dispositivo: el activo.
 */
export type EstadoConnect = DispositivoConnect | null | undefined

export interface DispositivoReproduccion {
  /** Texto visible: «Este PC» o el nombre del aparato externo. */
  nombre: string
  /** Glifo Nerd Font del tipo de aparato. */
  glifo: string
  /** true si el audio sale por este equipo. */
  local: boolean
}

export const NOMBRE_ESTE_PC = "Este PC"

// Glifos Material Design de la Nerd Font, por punto de código para no depender de
// que el editor conserve el carácter privado.
export const GLIFOS_DISPOSITIVO = {
  pc: "\u{F0379}",          // monitor
  movil: "\u{F011C}",       // cellphone
  tablet: "\u{F04F6}",      // tablet
  altavoz: "\u{F04C3}",     // speaker
  auriculares: "\u{F02CB}", // headphones
  tele: "\u{F0502}",        // television
  emision: "\u{F0118}",     // cast
  coche: "\u{F010B}",       // car
  consola: "\u{F02B4}",     // gamepad-variant
} as const

const TIPOS: Record<string, { glifo: string; detalle: string }> = {
  computer: { glifo: GLIFOS_DISPOSITIVO.pc, detalle: "Ordenador" },
  smartphone: { glifo: GLIFOS_DISPOSITIVO.movil, detalle: "Móvil" },
  tablet: { glifo: GLIFOS_DISPOSITIVO.tablet, detalle: "Tablet" },
  speaker: { glifo: GLIFOS_DISPOSITIVO.altavoz, detalle: "Altavoz" },
  tv: { glifo: GLIFOS_DISPOSITIVO.tele, detalle: "Televisión" },
  avr: { glifo: GLIFOS_DISPOSITIVO.altavoz, detalle: "Receptor de audio" },
  stb: { glifo: GLIFOS_DISPOSITIVO.tele, detalle: "Descodificador" },
  audiodongle: { glifo: GLIFOS_DISPOSITIVO.altavoz, detalle: "Adaptador de audio" },
  gameconsole: { glifo: GLIFOS_DISPOSITIVO.consola, detalle: "Consola" },
  castvideo: { glifo: GLIFOS_DISPOSITIVO.emision, detalle: "Chromecast" },
  castaudio: { glifo: GLIFOS_DISPOSITIVO.emision, detalle: "Chromecast" },
  automobile: { glifo: GLIFOS_DISPOSITIVO.coche, detalle: "Coche" },
}

// Spotify no tiene un tipo «auriculares»: unos cascos con Connect propio llegan
// como `Speaker` o `Unknown`. El nombre lo delata casi siempre.
const PARECE_AURICULARES = /head(phone|set)|buds|airpods|auricular|cascos|earphone/i

/** Minúsculas y solo letras/dígitos: "WH-1000XM4 (A2DP)" y "wh1000xm4" comparan igual. */
export function normalizarNombre(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

/**
 * true si el nombre que da Spotify es el de una salida de audio de este PC. Igualdad
 * o inclusión en cualquier sentido (la descripción de PipeWire suele llevar el
 * perfil detrás: "WH-1000XM4 Estéreo"), con un mínimo de 4 caracteres para que un
 * nombre corto («TV», «PC») no case por casualidad.
 */
export function casaConSalidaLocal(nombre: string, salidasLocales: string[]): boolean {
  const n = normalizarNombre(nombre)
  if (n.length < 4) return false
  return salidasLocales.some((s) => {
    const l = normalizarNombre(s)
    return l.length >= 4 && (l === n || l.includes(n) || n.includes(l))
  })
}

function estePC(): DispositivoReproduccion {
  return {
    nombre: NOMBRE_ESTE_PC,
    glifo: GLIFOS_DISPOSITIVO.pc,
    local: true,
  }
}

/**
 * Dónde suena un reproductor.
 * @param salidasLocales nombres de la salida de audio por defecto de este PC (nick,
 *   descripción…), el primero el más legible: va al tooltip.
 */
export function resolverDispositivo(opciones: {
  esSpotify: boolean
  connect: EstadoConnect
  salidasLocales: string[]
  hostname: string
}): DispositivoReproduccion | null {
  const { esSpotify, connect, salidasLocales, hostname } = opciones
  if (!esSpotify || connect === null) return estePC()
  if (connect === undefined) return null

  const nombre = connect.nombre.trim()
  const tipo = connect.tipo.trim().toLowerCase()
  const host = normalizarNombre(hostname)
  if (tipo === "computer" && host && normalizarNombre(nombre) === host) return estePC()
  if (casaConSalidaLocal(nombre, salidasLocales)) return estePC()

  const conocido = TIPOS[tipo]
  const glifo = PARECE_AURICULARES.test(nombre)
    ? GLIFOS_DISPOSITIVO.auriculares
    : conocido?.glifo ?? GLIFOS_DISPOSITIVO.altavoz
  return {
    nombre: nombre || conocido?.detalle || "Otro dispositivo",
    glifo,
    local: false,
  }
}

/**
 * Cuerpo de `GET /me/player` → dispositivo activo. `null` si no hay reproducción
 * (204, cuerpo vacío) o si no se entiende: mejor «Este PC» que un nombre inventado.
 */
export function parsearDispositivoConnect(cuerpo: string): DispositivoConnect | null {
  if (!cuerpo.trim()) return null
  try {
    const d = JSON.parse(cuerpo)?.device
    if (!d || typeof d.name !== "string") return null
    return { nombre: d.name, tipo: typeof d.type === "string" ? d.type : "" }
  } catch (_) {
    return null
  }
}
