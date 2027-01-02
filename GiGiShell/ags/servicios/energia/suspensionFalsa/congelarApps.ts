// Congela scopes de aplicaciones permitidas. Es el último efector: puede detener
// procesos con datos en curso y debe restaurarse primero al salir. Contrato y
// recuperación tras un cierre de AGS: docs/suspension-falsa.md.
import { execAsync } from "ags/process"
import type { EfectorSuspensionFalsa } from "./efectores"
import { sfAppsCongeladas } from "../powerState"
import { scopesACongelar } from "./scopesApps"
import { listarScopesDeSesion } from "./scopesSystemd"

/** Lo que congelamos NOSOTROS. Se usa como refuerzo del deshielo (unión con el allowlist
 *  vivo), no como su única fuente: una app que el usuario quite del allowlist mientras está
 *  congelada tiene que descongelarse igual, y una que congelara un AGS anterior no está
 *  aquí. */
const congelados = new Set<string>()

async function listarScopes(): Promise<string> {
  try {
    return await listarScopesDeSesion()
  } catch (error) {
    // Sin systemd de usuario no hay nada que congelar ni que descongelar: no-op limpio.
    console.error("[suspension-falsa] no se pudieron listar los scopes:", error)
    return ""
  }
}

/** Un `freeze`/`thaw` por unidad, cada uno aislado: una unidad que ya no existe (la app se
 *  cerró entre el listado y esto) no puede impedir que se traten las demás. */
async function accionSobre(verbo: "freeze" | "thaw", unidad: string): Promise<boolean> {
  try {
    await execAsync(["systemctl", "--user", verbo, unidad])
    return true
  } catch (error) {
    console.error(`[suspension-falsa] ${verbo} ${unidad}:`, error)
    return false
  }
}

export const efectorCongelarApps: EfectorSuspensionFalsa = {
  nombre: "congelar-apps",

  async aplicar() {
    const allowlist = sfAppsCongeladas.get()
    // La lista nace VACÍA y es explícita: sin nada dentro, ni se lanza el subproceso.
    if (!allowlist.length) return

    for (const unidad of scopesACongelar(await listarScopes(), allowlist)) {
      // Se apunta solo lo que se congeló de verdad. Apuntar un fallo haría que la salida
      // lanzara un `thaw` inútil — inofensivo, pero mentiría sobre lo que se hizo.
      if (await accionSobre("freeze", unidad)) congelados.add(unidad)
    }
  },

  async restaurar() {
    // Se vacía ANTES de esperar a nada: `restaurar()` debe ser idempotente y los `await` de
    // abajo ceden el bucle, así que una segunda llamada (atajo pulsado dos veces, salida
    // solapada con el `init`) no puede volver a recorrer la misma lista.
    const mios = [...congelados]
    congelados.clear()

    const allowlist = sfAppsCongeladas.get()
    // Con la lista vacía y nada apuntado, ni se lista: el caso normal del arranque.
    if (!mios.length && !allowlist.length) return

    // UNIÓN de las dos fuentes, y hacen falta las dos:
    //  · lo apuntado cubre a la app que el usuario ha quitado del allowlist mientras estaba
    //    congelada (sin esto se quedaría congelada para siempre, y quitarla de la lista es
    //    justo lo que haría alguien al ver que «no responde»);
    //  · el allowlist vivo cubre lo que congeló un AGS que ya no existe, que es el caso para
    //    el que `initSuspensionFalsa()` llama aquí al arrancar el shell.
    const unidades = new Set(mios)
    if (allowlist.length) {
      for (const unidad of scopesACongelar(await listarScopes(), allowlist)) unidades.add(unidad)
    }

    for (const unidad of unidades) await accionSobre("thaw", unidad)
  },
}
