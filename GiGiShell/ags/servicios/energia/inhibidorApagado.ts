// Bloqueo de apagado, reinicio, suspensión e hibernación: un inhibidor de logind
// (`sleep:shutdown`, modo block) pedido por D-Bus. Desde systemd 257 vale también para
// root, así que cubre de golpe el menú de energía, el botón físico y una terminal.
//
// El bloqueo ES el descriptor que devuelve logind: dura mientras esté abierto. Por eso no
// hay un proceso `systemd-inhibit` que vigilar, y si AGS muere el kernel lo cierra y el
// equipo se puede volver a apagar: nunca queda un bloqueo huérfano sin UI donde quitarlo.

import Gio from "gi://Gio"
import GLib from "gi://GLib"

let descriptores: number[] = []
let deseado = false
let pidiendo = false

function soltar() {
  for (const fd of descriptores) {
    try { GLib.close(fd) } catch (error) {
      console.error("[inhibidor-apagado] no se pudo cerrar el descriptor:", error)
    }
  }
  descriptores = []
}

/** Pone o quita el bloqueo (idempotente). `alFallar` se llama si logind lo rechaza, para
 *  que la UI no enseñe un bloqueo que no existe. */
export function fijarInhibidorApagado(activo: boolean, alFallar: () => void) {
  deseado = activo
  if (!activo) { soltar(); return }
  if (pidiendo || descriptores.length > 0) return

  const fallo = (error: unknown) => {
    pidiendo = false
    console.error("[inhibidor-apagado] logind no concedió el bloqueo:", error)
    if (deseado) alFallar()
  }
  pidiendo = true
  try {
    Gio.DBus.system.call_with_unix_fd_list(
      "org.freedesktop.login1", "/org/freedesktop/login1",
      "org.freedesktop.login1.Manager", "Inhibit",
      new GLib.Variant("(ssss)", [
        "sleep:shutdown", "GiGiShell", "Wake up con «Bloquear apagado» activado", "block",
      ]),
      new GLib.VariantType("(h)"), Gio.DBusCallFlags.NONE, 5000, null, null,
      (conexion, resultado) => {
        try {
          const [, lista] = conexion!.call_with_unix_fd_list_finish(resultado)
          descriptores = lista!.steal_fds()
          pidiendo = false
          // Se apagó mientras logind contestaba.
          if (!deseado) soltar()
        } catch (error) {
          fallo(error)
        }
      },
    )
  } catch (error) {
    fallo(error)
  }
}
