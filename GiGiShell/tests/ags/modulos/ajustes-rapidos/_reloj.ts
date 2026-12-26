// Reloj de mentira para los temporizadores de GLib: avanza a mano, respetando los plazos. No es un test.
import { GLib } from "../../_tsx.ts"
import { turno } from "../../servicios/energia/_falsos.ts"

const pendientes = new Map<number, { cuando: number; cada: number; fn: () => unknown }>()
let ahora = 0
let siguiente = 1

const programar = (ms: number, fn: () => unknown) => {
  pendientes.set(siguiente, { cuando: ahora + ms, cada: ms, fn })
  return siguiente++
}

/** Hay que llamarlo antes de cargar el módulo. */
export function ponerReloj() {
  GLib.timeout_add = (_p: number, ms: number, fn: () => unknown) => programar(ms, fn)
  GLib.timeout_add_seconds = (_p: number, s: number, fn: () => unknown) => programar(s * 1000, fn)
  GLib.idle_add = (_p: number, fn: () => unknown) => programar(0, fn)
  GLib.source_remove = (id: number) => pendientes.delete(id)
}

export async function asentar() {
  for (let i = 0; i < 8; i++) await turno()
}

/** Deja pasar `ms`, venciendo por orden lo que toque. */
export async function avanzar(ms: number) {
  const fin = ahora + ms
  await asentar()
  for (let vueltas = 0; vueltas < 2000; vueltas++) {
    const proximo = [...pendientes].filter(([, t]) => t.cuando <= fin)
      .sort((a, b) => a[1].cuando - b[1].cuando)[0]
    if (!proximo) break
    const [id, t] = proximo
    ahora = t.cuando
    pendientes.delete(id)
    if (t.fn() === true) pendientes.set(id, { ...t, cuando: ahora + Math.max(t.cada, 1) })
    await asentar()
  }
  ahora = fin
}
