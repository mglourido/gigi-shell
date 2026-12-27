// Ayudas para probar widgets: registro de llamadas, objetos con señales que cuentan sus escuchas y
// desmontaje de lo construido. No es un test.
import assert from "node:assert/strict"
import { arbol, limpiezas, suscripcionesVivas, textos } from "../_gtk.ts"
import { relojes } from "../servicios/energia/_falsos.ts"

/** Todo lo que los dobles de `espia` han recibido, en orden: `[nombre, ...argumentos]`. */
export const llamadas: unknown[][] = []
export const espia = (nombre: string, devolver?: unknown) => (...args: unknown[]) => {
  llamadas.push([nombre, ...args])
  return typeof devolver === "function" ? devolver(...args) : devolver
}
/** Devuelve lo anotado y lo vacía. */
export const anotado = () => llamadas.splice(0)

/** Un objeto GObject de mentira: `avisar` dispara una señal y `escuchas` cuenta las conectadas. */
export function emisor<T extends object>(datos: T) {
  const oyentes = new Map<number, [string, (...a: any[]) => void]>()
  let id = 0
  return Object.assign(datos, {
    connect(senal: string, fn: (...a: any[]) => void) { oyentes.set(++id, [senal, fn]); return id },
    disconnect(n: number) { oyentes.delete(n) },
    avisar(senal: string, ...args: unknown[]) {
      for (const [s, fn] of [...oyentes.values()]) if (s === senal) fn(datos, ...args)
    },
    escuchas: () => oyentes.size,
  })
}

/** Lo que haría GTK al destruir la rama: ejecuta los `onCleanup` pendientes. */
export function desmontar() {
  for (const limpiar of limpiezas.splice(0)) limpiar()
}

/** Montar y desechar (un monitor que llega y se va) deja las suscripciones, las señales de `emisores`
 * y los temporizadores como estaban. Antes se ensaya una vez: lo perezoso de módulo se crea entonces. */
export function sinRestos(montar: () => unknown, emisores: { escuchas(): number }[] = []) {
  const cuenta = () => ({
    suscripciones: suscripcionesVivas(), temporizadores: relojes.size,
    senales: emisores.reduce((n, e) => n + e.escuchas(), 0),
  })
  montar()
  desmontar()
  const antes = cuenta()
  montar()
  desmontar()
  assert.deepEqual(cuenta(), antes)
}

/** El botón (lo que tenga `onClicked` o `clicked` conectado) cuyo texto visible contiene `texto`. */
export function boton(raiz: any, texto: string | RegExp): any {
  const vale = (t: string) => typeof texto === "string" ? t === texto : texto.test(t)
  const hallados = arbol(raiz).filter((n) => n?.props && (n.props.onClicked || n.senales.has("clicked"))
    && (textos(n, false).some(vale) || (typeof n.props.label === "string" && vale(n.props.label))))
  if (hallados.length !== 1) {
    throw new Error(`${hallados.length} botones con «${texto}» (textos: ${textos(raiz, false).join(" | ")})`)
  }
  return hallados[0]
}

/** El primer nodo de ese tipo («Gtk.GestureClick», «window»…). */
export const deTipo = (raiz: any, tipo: string): any[] => arbol(raiz).filter((n) => n?.tipo === tipo)
