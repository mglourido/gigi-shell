// Ayudas para las pruebas de la interfaz de Orion, sobre los dobles de ../../_gtk.ts. No es un test.
import assert from "node:assert/strict"
import { arbol, emitir, porClase, textos, tiene } from "../../_gtk.ts"

/** Los controladores de un widget: los añadidos con `add_controller` y los puestos como hijos en JSX. */
export function controladores(w: any, tipo: string): any[] {
  const anadidos = w.llamadas.filter(([n]: [string]) => n === "add_controller").map(([, a]: [string, any[]]) => a[0])
  return [...anadidos, ...w.hijos].filter((c: any) => c?.tipo?.includes(tipo))
}

/** Emite `senal` en el controlador `tipo` de `w` y devuelve lo que responde el manejador. */
export function gesto(w: any, tipo: string, senal: string, ...args: unknown[]): unknown {
  const c = controladores(w, tipo).find((x) => x.senales.has(senal) || x.props[enJsx(senal)])
  assert.ok(c, `${w.tipo} no tiene ${tipo} con «${senal}»`)
  const jsx = c.props[enJsx(senal)]
  return jsx ? jsx(c, ...args) : emitir(c, senal, ...args)[0]
}

const enJsx = (senal: string) => `on${senal.replace(/(^|-)(\w)/g, (_, _g, l) => l.toUpperCase())}`

/** El primer widget de `raiz` con esa clase y, si se da, con ese texto dentro. */
export function uno(raiz: any, clase: string, texto?: string): any {
  const w = porClase(raiz, clase).find((n) => texto === undefined || textos(n, false).includes(texto))
  assert.ok(w, `no hay .${clase}${texto ? ` «${texto}»` : ""}; textos: ${textos(raiz, false).join(" | ")}`)
  return w
}

export const deTipo = (raiz: any, tipo: string) => arbol(raiz).filter((n) => n?.tipo === tipo)

/** `gtkUtils` para los widgets de mentira: el FlowBox no tiene `get_child_at_index`. */
export const gtkUtilsDoble = {
  vaciarFlowBox: (flow: any) => { for (const h of [...flow.hijos]) flow.remove(h) },
  vaciarCaja: (caja: any, conservar?: unknown) => { for (const h of [...caja.hijos]) if (h !== conservar) caja.remove(h) },
}

/** Como `arbol`, más lo que se cuelga con `add_overlay` (que el doble solo anota). */
export function hondo(w: any): any[] {
  if (!w || typeof w !== "object" || !w.props) return []
  const encima = w.llamadas.filter(([n]: [string]) => n === "add_overlay").map(([, a]: [string, any[]]) => a[0])
  return [w, ...[...w.hijos, ...encima].flatMap(hondo)]
}

/** Lo que se lee dentro de `w`, contando entradas de texto y overlays. */
export const leido = (w: any): string[] => hondo(w)
  .flatMap((n) => [n.props.label, n.props.text])
  .flatMap((t) => (typeof t === "function" ? [t()] : [t]))
  .filter((t) => typeof t === "string" && t !== "")

/** El widget de `raiz` (más hondo, el primero) con esa clase y ese texto. */
export function hallar(raiz: any, clase: string, texto?: string): any {
  const todos = hondo(raiz).filter((n) => tiene(n, clase) && (texto === undefined || leido(n).includes(texto)))
  assert.ok(todos.length, `no hay .${clase}${texto ? ` «${texto}»` : ""}; se lee: ${leido(raiz).join(" | ")}`)
  return todos[0]
}

export const todos = (raiz: any, clase: string) => hondo(raiz).filter((n) => tiene(n, clase))
