// Carga los componentes compartidos REALES de Ajustes para montar una sección entera sobre ellos, y
// encuentra sus controles por el título que los acompaña en pantalla. No es un test.
import { arbol, createState, pulsar, textos, tiene } from "../../_gtk.ts"
import { cargarTsx } from "../../_tsx.ts"
import { llamadas } from "../_dobles.ts"

const BASE = "ags/modulos/ajustes/componentes"

/** En orden de dependencia. Devuelve los `dobles` con los que cargar después la sección. */
export async function cargarComunes(dobles: Record<string, Record<string, unknown>> = {}) {
  const hechos: Record<string, any> = { ...dobles }
  for (const ruta of [
    "ags/componentes/Interruptor", `${BASE}/TextoInformativo`, `${BASE}/TituloSubseccion`, `${BASE}/TituloAjuste`,
    `${BASE}/TituloSeccion`, `${BASE}/EncabezadoAjuste`, `${BASE}/FilaAjuste`, `${BASE}/AjusteInterruptor`,
    `${BASE}/BotonAjustes`, `${BASE}/BotonConfirmar`, `${BASE}/FilaSelector`, `${BASE}/EntradaTextoAjustes`,
    `${BASE}/ListaAjustes`, `${BASE}/PaginacionAjustes`, `${BASE}/TarjetaAjustes`, `${BASE}/protegido`,
    `${BASE}/FilaTextoEliminable`, `${BASE}/ListaClasesVentana`,
  ]) {
    if (!hechos[ruta]) hechos[ruta] = await cargarTsx(`${ruta}.tsx`, { dobles: hechos })
  }
  return hechos
}

/** La rama más pequeña que tiene a la vez el texto `titulo` y algo que cumple `es`. */
export function junto(raiz: any, titulo: string | RegExp, es: (n: any) => boolean): any {
  const vale = (t: string) => typeof titulo === "string" ? t === titulo : titulo.test(t)
  let mejor: any[] | null = null
  let tamano = Infinity
  for (const rama of arbol(raiz)) {
    if (!rama?.props || !textos(rama, false).some(vale)) continue
    const dentro = arbol(rama)
    const hallados = dentro.filter((n) => n?.props && es(n))
    if (hallados.length && dentro.length < tamano) { mejor = hallados; tamano = dentro.length }
  }
  if (!mejor) throw new Error(`nada junto a «${titulo}» (textos: ${textos(raiz, false).join(" | ")})`)
  return mejor[0]
}

export const esInterruptor = (n: any) => tiene(n, "qs-toggle")
export const esBoton = (n: any) => n.tipo === "button" || n.senales?.has("clicked")

/** El interruptor de la fila con ese título. */
export const interruptor = (raiz: any, titulo: string | RegExp) => junto(raiz, titulo, esInterruptor)
export const alternar = (raiz: any, titulo: string | RegExp) => pulsar(interruptor(raiz, titulo))
export const encendido = (w: any) => tiene(w, "on")

export const estado = <T>(inicial: T) => {
  const [leer, poner] = createState(inicial)
  return Object.assign(leer, { poner })
}

/** Doble de `preferences`: por cada ajuste, `nombre` (accessor) y `setNombre`, que anota y lo cambia. */
export function ajustes<T extends Record<string, unknown>>(valores: T) {
  const prefs: Record<string, any> = {}
  for (const [nombre, inicial] of Object.entries(valores)) {
    const valor = estado(inicial)
    const poner = `set${nombre[0].toUpperCase()}${nombre.slice(1)}`
    prefs[nombre] = valor
    prefs[poner] = (v: unknown) => { llamadas.push([poner, v]); valor.poner(v) }
  }
  return prefs
}

/** La entrada de texto con ese `placeholder`, con `get_text`/`set_text` de verdad. */
export function entrada(raiz: any, placeholder: string): any {
  const [w] = arbol(raiz).filter((n) => n?.props?.placeholderText === placeholder)
  if (!w) throw new Error(`no hay entrada «${placeholder}»`)
  if (!w.get_text || w.texto === undefined) {
    w.texto = ""
    w.get_text = () => w.texto
    w.set_text = (t: string) => { w.texto = t; w.props.onChanged?.(w) }
  }
  return w
}
