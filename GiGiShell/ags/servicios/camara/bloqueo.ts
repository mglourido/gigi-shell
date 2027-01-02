// Control de bloqueo por helper root y regla udev. El contrato de permisos, estado
// y prioridad de la regla está en docs/hyprland-modulos/camara/README.md.
import { createState } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import { fijarGestos } from "../gestos/control.ts"

const HELPER = "/usr/local/bin/gigishell-camara"

export const [camaraBloqueada, setCamaraBloqueada] = createState(false)
/** Hay helper instalado, o sea que el interruptor puede existir. */
export const [bloqueoDisponible, setBloqueoDisponible] = createState(false)
/** Una orden en vuelo: la UI deshabilita el interruptor mientras dura. `udevadm settle` puede
 *  tardar un instante y dos pulsaciones seguidas se pisarían. */
export const [bloqueoOcupado, setBloqueoOcupado] = createState(false)

function hayHelper(): boolean {
  return GLib.file_test(HELPER, GLib.FileTest.IS_EXECUTABLE)
}

/** Relee el estado del sistema. Barato: un proceso que solo hace un `test -f`. */
export async function refrescarBloqueo() {
  if (!hayHelper()) {
    setBloqueoDisponible(false)
    // Y NO se toca `camaraBloqueada`: sin helper no se sabe nada, y dejarlo en `false` sería
    // afirmar que la cámara está libre. La UI no lo enseña de todos modos.
    return
  }
  setBloqueoDisponible(true)
  try {
    const salida = await execAsync([HELPER, "status"])
    setCamaraBloqueada(salida.trim().startsWith("blocked"))
  } catch (e) {
    console.error("[camara] status del bloqueo:", e)
  }
}

/** Bloquea o desbloquea. Devuelve el estado real leído DESPUÉS de la orden, que no tiene por qué
 *  ser el pedido: si `udevadm` falla, el helper avisa y el interruptor debe volverse atrás en vez
 *  de quedarse mintiendo.
 *
 *  Bloquear apaga además el modo gestos: el bloqueo no corta la cámara que ya tenga abierta. Va
 *  en paralelo para que ninguna de las dos órdenes dependa de la otra (el demonio lo vigila también
 *  por su cuenta, por si el bloqueo llega desde fuera del shell). */
export async function fijarBloqueo(bloquear: boolean): Promise<boolean> {
  if (!hayHelper()) return camaraBloqueada.get()
  setBloqueoOcupado(true)
  const apagado = bloquear
    ? fijarGestos(false).catch((e) => console.error("[camara] apagar gestos:", e))
    : null
  try {
    await execAsync(["sudo", "-n", HELPER, bloquear ? "block" : "unblock"])
  } catch (e) {
    // `sudo -n` (no interactivo) falla en vez de quedarse esperando una contraseña que nadie va a
    // teclear: un panel no tiene dónde pedirla, y sin `-n` el proceso se quedaría colgado con el
    // interruptor a medias para siempre.
    console.error("[camara] bloqueo:", e)
  }
  await apagado
  await refrescarBloqueo()
  setBloqueoOcupado(false)
  return camaraBloqueada.get()
}

export function alternarBloqueo() {
  void fijarBloqueo(!camaraBloqueada.get())
}
