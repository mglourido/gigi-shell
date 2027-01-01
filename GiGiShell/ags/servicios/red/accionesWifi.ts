import { execAsync } from "ags/process"
import Gio from "gi://Gio"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

// El contrato de comandos y errores de NetworkManager se adapta aquí.
async function nmcli(args: string[], limite?: number): Promise<void> {
  const argv = ["nmcli", ...args]
  await execAsync(limite === undefined ? argv : ["timeout", String(limite), ...argv])
}

export function fijarRadioWifi(encendida: boolean): Promise<void> {
  return nmcli(["radio", "wifi", encendida ? "on" : "off"])
}

export function escanearWifi(): Promise<void> {
  return nmcli(["device", "wifi", "rescan"])
}

export function comprobarConectividadRed(): Promise<void> {
  return nmcli(["networking", "connectivity", "check"])
}

export function conectarWifi(ssid: string): Promise<void> {
  return nmcli(["device", "wifi", "connect", ssid], 15)
}

export function activarPerfilWifi(uuid: string): Promise<void> {
  return nmcli(["connection", "up", "uuid", uuid], 20)
}

export async function abrirEditorRed(): Promise<void> {
  await execAsync(prioridadNormal(["nm-connection-editor"]))
}

export async function abrirPortalCautivo(): Promise<void> {
  await execAsync(prioridadNormal(["xdg-open", "http://nmcheck.gnome.org/check_network_status.txt"]))
}

export function faltaSecretoWifi(error: unknown): boolean {
  const detalle = error instanceof Error ? error.message : String(error)
  return /Secrets were required, but not provided|Se necesitan secretos, pero no se han proporcionado/i.test(detalle)
    || (/802-11-wireless-security\.psk/i.test(detalle)
      && /--ask/i.test(detalle)
      && /not (?:given|provided)|no se (?:indica|ha proporcionado|proporciona)/i.test(detalle))
}

/** Entrega el secreto por stdin para mantenerlo fuera de la lista de procesos. */
export function conectarWifiConContrasena(ssid: string, contrasena: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const banderas = Gio.SubprocessFlags.STDIN_PIPE
        | Gio.SubprocessFlags.STDOUT_PIPE
        | Gio.SubprocessFlags.STDERR_PIPE
      const proceso = Gio.Subprocess.new(
        ["timeout", "20", "nmcli", "--ask", "device", "wifi", "connect", ssid],
        banderas,
      )
      proceso.communicate_utf8_async(`${contrasena}\n`, null, (subproceso, resultado) => {
        try {
          const [, , stderr] = subproceso.communicate_utf8_finish(resultado)
          if (subproceso.get_successful()) resolve()
          else reject(new Error((stderr ?? "").trim() || "No se pudo activar la conexión Wi-Fi"))
        } catch (error) {
          reject(error)
        }
      })
    } catch (error) {
      reject(error)
    }
  })
}
