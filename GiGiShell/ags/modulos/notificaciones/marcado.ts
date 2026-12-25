// Conversión del marcado que admite la especificación freedesktop (<b>, <i>, <u>,
// <a>, <img>) al subconjunto que entiende Pango. No basta con pasar el cuerpo tal
// cual a un label con `useMarkup`: si el marcado no está balanceado, si trae una
// etiqueta que Pango no conoce (<img>) o si lleva un `&` suelto, `set_markup` falla
// entero y la notificación se queda **sin texto**, sin más rastro que un warning en
// el log. Por eso se reescribe siempre: se escapa el texto, se dejan pasar solo las
// etiquetas conocidas y se cierran al final las que la app dejó abiertas.

/** Etiquetas de Pango que se dejan pasar; el resto se descarta. */
const ETIQUETAS_PERMITIDAS = new Set(["b", "i", "u", "s", "tt", "big", "small"])

/**
 * Etiquetas que se traducen a otra de Pango. `<a href>` se degrada a subrayado en
 * lugar de mantenerse como enlace: un enlace vivo dentro del popup o de la tarjeta
 * se comería el clic que ya usan el botón y los gestos.
 */
const ETIQUETAS_TRADUCIDAS: Record<string, string> = { a: "u" }

const ENTIDAD_VALIDA = /&(?:amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-fA-F]+));/y

/** ¿Admite GMarkup esa referencia numérica? Con `&#0;` o un sustituto suelto rechaza el marcado
 *  entero y la tarjeta sale sin texto. */
function referenciaValida(punto: number): boolean {
  return (punto > 0 && punto <= 0xd7ff) || (punto >= 0xe000 && punto <= 0xfffd)
    || (punto >= 0x10000 && punto <= 0x10ffff)
}

/** Escapa texto plano para usarlo como marcado, respetando las entidades ya válidas. */
export function escaparPango(texto: string): string {
  let salida = ""
  for (let i = 0; i < texto.length; i++) {
    const caracter = texto[i]
    if (caracter === "&") {
      ENTIDAD_VALIDA.lastIndex = i
      const entidad = ENTIDAD_VALIDA.exec(texto)
      const numerica = entidad?.[1] ?? entidad?.[2]
      if (entidad && (numerica === undefined || referenciaValida(parseInt(numerica, entidad[1] ? 10 : 16)))) {
        salida += texto.slice(i, ENTIDAD_VALIDA.lastIndex)
        i = ENTIDAD_VALIDA.lastIndex - 1
        continue
      }
      salida += "&amp;"
    } else if (caracter === "<") salida += "&lt;"
    else if (caracter === ">") salida += "&gt;"
    else salida += caracter
  }
  return salida
}

// Cada carácter tiene UNA sola lectura posible (una comilla suelta solo cuenta como carácter si no
// tiene pareja): con alternativas solapadas, `<a ` seguido de unas decenas de comillas y sin `>`
// retrocedía de forma exponencial y congelaba el shell.
const ETIQUETA = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?![a-zA-Z0-9])((?:"[^"]*"|'[^']*'|"(?![^"]*")|'(?![^']*')|[^>"'])*)>/g

/**
 * Devuelve el cuerpo como marcado de Pango válido y balanceado. Las etiquetas
 * desconocidas (incluida `<img>`, que Pango no sabe pintar) desaparecen sin llevarse
 * por delante el texto que envuelven.
 */
export function aMarcadoPango(texto: string): string {
  let salida = ""
  let posicion = 0
  const abiertas: string[] = []

  for (const coincidencia of texto.matchAll(ETIQUETA)) {
    const indice = coincidencia.index!
    salida += escaparPango(texto.slice(posicion, indice))
    posicion = indice + coincidencia[0].length

    const esCierre = coincidencia[1] === "/"
    const nombre = coincidencia[2].toLowerCase()

    if (nombre === "br") {
      if (!esCierre) salida += "\n"
      continue
    }

    const etiqueta = ETIQUETAS_TRADUCIDAS[nombre] ?? nombre
    if (!ETIQUETAS_PERMITIDAS.has(etiqueta)) continue

    if (!esCierre) {
      abiertas.push(etiqueta)
      salida += `<${etiqueta}>`
      continue
    }

    // Un cierre sin apertura se descarta. Si cierra algo que quedó por debajo de
    // otras aperturas, se cierran también esas: Pango no admite solapamientos.
    const profundidad = abiertas.lastIndexOf(etiqueta)
    if (profundidad < 0) continue
    while (abiertas.length > profundidad) salida += `</${abiertas.pop()}>`
  }

  salida += escaparPango(texto.slice(posicion))
  while (abiertas.length) salida += `</${abiertas.pop()}>`
  return salida
}

// Pango cuenta `lines` POR PÁRRAFO: con `lines={2}`, un cuerpo con diez saltos de línea
// pinta diez líneas o más. También son párrafos los separadores Unicode y las entidades
// numéricas, que `escaparPango` deja pasar y Pango resuelve después.
const SEPARADORES_PARRAFO = /\s*(?:[\n\r\f\v\u0085\u2028\u2029]|&#0*1[0-3];|&#[xX]0*[a-dA-D];)(?:\s|&#0*1[0-3];|&#[xX]0*[a-dA-D];)*/g

/** Une los párrafos en uno solo, para que el límite de líneas del popup sea real. */
export function aplanarParrafos(texto: string): string {
  return texto.replace(SEPARADORES_PARRAFO, " ").trim()
}

/**
 * Texto plano equivalente: quita el marcado y resuelve las entidades. Se usa donde
 * no cabe estilo (tooltips, medida de líneas para decidir si la tarjeta expande).
 */
export function limpiarMarcado(texto: string): string {
  // Solo se quita lo que tiene forma de etiqueta: «CPU <10 % y >90 %» no es marcado. Las entidades,
  // en una sola pasada para no resolver dos veces `&amp;lt;`.
  return texto
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(ETIQUETA, "")
    .replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/g, (entidad, nombre, dec, hex) => {
      if (nombre) return ENTIDADES[nombre]
      const punto = dec ? parseInt(dec, 10) : parseInt(hex, 16)
      return referenciaValida(punto) ? String.fromCodePoint(punto) : entidad
    })
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
