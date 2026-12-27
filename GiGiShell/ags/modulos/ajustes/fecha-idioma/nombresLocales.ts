// Cómo se llama cada idioma en el selector de Ajustes. Mandan los textos de `fecha-idioma.json`; el
// resto del catálogo de glibc lo traduce ICU (`Intl`), que no conoce todos los códigos: esos van en
// `nombresPorCodigo`, y `tests/contratos/region-reales` se pone en rojo si falta alguno.
import textos from "../../../textos/ajustes/fecha-idioma.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear.ts"

// Nombre legible de un locale: "es_ES.UTF-8" → "Español (ES)".
const nombresIdioma = textos.idioma.nombres
const NOMBRES: Record<string, string> = {
  ...textos.idioma.nombresPorCodigo,
  es: nombresIdioma.espanol, en: nombresIdioma.ingles, fr: nombresIdioma.frances,
  de: nombresIdioma.aleman, pt: nombresIdioma.portugues, it: nombresIdioma.italiano,
  ca: nombresIdioma.catalan, gl: nombresIdioma.gallego, eu: nombresIdioma.euskera,
  nl: nombresIdioma.neerlandes, ru: nombresIdioma.ruso, pl: nombresIdioma.polaco,
  ja: nombresIdioma.japones, zh: nombresIdioma.chino, ko: nombresIdioma.coreano,
  ar: nombresIdioma.arabe, sv: nombresIdioma.sueco, no: nombresIdioma.noruego,
  nb: nombresIdioma.noruegoBokmal, nn: nombresIdioma.noruegoNynorsk,
  da: nombresIdioma.danes, fi: nombresIdioma.fines, cs: nombresIdioma.checo,
  sk: nombresIdioma.eslovaco, hu: nombresIdioma.hungaro, ro: nombresIdioma.rumano,
  bg: nombresIdioma.bulgaro, el: nombresIdioma.griego, tr: nombresIdioma.turco,
  uk: nombresIdioma.ucraniano, he: nombresIdioma.hebreo, hi: nombresIdioma.hindi,
  th: nombresIdioma.tailandes, vi: nombresIdioma.vietnamita, id: nombresIdioma.indonesio,
  ms: nombresIdioma.malayo, fa: nombresIdioma.persa, cy: nombresIdioma.gales,
  ga: nombresIdioma.irlandes, is: nombresIdioma.islandes, hr: nombresIdioma.croata,
  sr: nombresIdioma.serbio, sl: nombresIdioma.esloveno, et: nombresIdioma.estonio,
  lv: nombresIdioma.leton, lt: nombresIdioma.lituano, mk: nombresIdioma.macedonio,
  sq: nombresIdioma.albanes, af: nombresIdioma.afrikaans, sw: nombresIdioma.suajili,
  bn: nombresIdioma.bengali, ta: nombresIdioma.tamil, te: nombresIdioma.telugu,
  ml: nombresIdioma.malayalam, kn: nombresIdioma["canarés"], mr: nombresIdioma.marati,
  gu: nombresIdioma.guyarati, pa: nombresIdioma.panyabi, ur: nombresIdioma.urdu,
  ka: nombresIdioma.georgiano, hy: nombresIdioma.armenio, az: nombresIdioma.azeri,
  kk: nombresIdioma.kazajo, uz: nombresIdioma.uzbeko, mn: nombresIdioma.mongol,
  km: nombresIdioma.jemer, lo: nombresIdioma.lao, my: nombresIdioma.birmano,
  si: nombresIdioma.cingales, ne: nombresIdioma.nepali, am: nombresIdioma.amarico,
  be: nombresIdioma.bielorruso,
}

let icu: Intl.DisplayNames | undefined

function nombreIdioma(codigo: string): string {
  if (NOMBRES[codigo]) return NOMBRES[codigo]
  // "C", "POSIX" o "" (sin idioma elegido) no son códigos y `of` lanzaría.
  if (!/^[a-z]{2,3}$/.test(codigo)) return codigo
  const nombre = (icu ??= new Intl.DisplayNames(["es"], { type: "language" })).of(codigo)
  if (!nombre || nombre === codigo) return codigo
  return nombre[0].toUpperCase() + nombre.slice(1)
}

export function nombreLocale(locale: string): string {
  const [codigo, resto] = locale.split("_")
  const pais = (resto ?? "").split(".")[0]
  const nombre = nombreIdioma(codigo)
  return pais ? formatearTexto(textos.idioma.formatoNombrePais, { nombre, pais }) : nombre
}
