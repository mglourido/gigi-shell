import Gio from "gi://Gio"
import GLib from "gi://GLib"

const SOCKET = "/run/gigishell-guardian.sock"

export function crearConexionGuardian(eventos: {
  conectado: () => void
  cerrado: () => void
  reintentar: () => void
  perdido: () => void
  aviso: (aviso: unknown) => void
}) {
  let intento: Gio.Cancellable | null = null
  let conexion: Gio.SocketConnection | null = null

  function cerrar() {
    const anterior = intento
    const abierta = conexion
    intento = conexion = null
    anterior?.cancel()
    try { abierta?.close(null) } catch { /* ya estaba cerrada */ }
    eventos.cerrado()
  }

  function perdida() {
    cerrar()
    eventos.perdido()
  }

  function leer(flujo: Gio.DataInputStream, actual: Gio.Cancellable) {
    if (intento !== actual) return
    flujo.read_line_async(GLib.PRIORITY_DEFAULT, actual, (_f, res) => {
      if (intento !== actual) return
      let linea: string | null
      try {
        ;[linea] = flujo.read_line_finish_utf8(res)
      } catch {
        perdida()
        return
      }
      if (linea === null) {
        perdida()
        return
      }
      try {
        eventos.aviso(JSON.parse(linea))
      } catch (e) {
        console.error("[guardian] aviso no válido:", e)
      }
      leer(flujo, actual)
    })
  }

  function conectar() {
    if (intento) return
    const actual = intento = new Gio.Cancellable()
    const cliente = new Gio.SocketClient()
    cliente.connect_async(Gio.UnixSocketAddress.new(SOCKET), actual, (_c, res) => {
      let abierta: Gio.SocketConnection
      try {
        abierta = cliente.connect_finish(res)
      } catch {
        if (intento === actual) {
          intento = null
          eventos.reintentar()
        }
        return
      }
      if (intento !== actual) {
        try { abierta.close(null) } catch { /* ya estaba cerrada */ }
        return
      }
      conexion = abierta
      const flujo = new Gio.DataInputStream({ base_stream: abierta.get_input_stream(), close_base_stream: false })
      eventos.conectado()
      leer(flujo, actual)
    })
  }

  function enviar(orden: Record<string, unknown>): boolean {
    if (!conexion) return false
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(orden) + "\n")
      conexion.get_output_stream().write_all(bytes, null)
      return true
    } catch (e) {
      console.error("[guardian] escribiendo en el socket:", e)
      perdida()
      return false
    }
  }

  return { conectar, cerrar, enviar }
}
