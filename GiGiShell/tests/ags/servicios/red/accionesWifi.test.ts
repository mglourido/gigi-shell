// Fallos de nmcli y de su proceso. Las órdenes de cada gesto y la clave por stdin se prueban en
// tests/ags/modulos/ajustes-rapidos/QuickSettings.wifi.test.ts.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

let resultadoComando: Promise<string> = Promise.resolve("")
let crearFalla: Error | null = null
let comunicarFalla: Error | null = null
let respuestaProceso = { correcto: true, stderr: "" }
const Gio = {
  SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_PIPE: 4 },
  Subprocess: {
    new: () => {
      if (crearFalla) throw crearFalla
      const proceso = {
        communicate_utf8_async: (_entrada: string, _cancelable: null, hecho: (proc: unknown, resultado: unknown) => void) => {
          queueMicrotask(() => hecho(proceso, {}))
        },
        communicate_utf8_finish: () => {
          if (comunicarFalla) throw comunicarFalla
          return [true, "", respuestaProceso.stderr]
        },
        get_successful: () => respuestaProceso.correcto,
      }
      return proceso
    },
  },
}
simular({
  "ags/process": { execAsync: () => resultadoComando },
  "gi://Gio": { default: Gio },
  "../../utilidades/prioridadNormal": { prioridadNormal: (argv: string[]) => argv },
})

const { conectarWifi, conectarWifiConContrasena, faltaSecretoWifi } = await import("../../../../ags/servicios/red/accionesWifi.ts")

beforeEach(() => {
  resultadoComando = Promise.resolve("")
  crearFalla = null
  comunicarFalla = null
  respuestaProceso = { correcto: true, stderr: "" }
})

test("si nmcli falla se conserva su mensaje, o uno genérico si no dio ninguno", async () => {
  respuestaProceso = { correcto: false, stderr: "  Se necesitan secretos, pero no se han proporcionado  " }
  await assert.rejects(conectarWifiConContrasena("Casa", "secreto"), { message: "Se necesitan secretos, pero no se han proporcionado" })
  respuestaProceso = { correcto: false, stderr: "" }
  await assert.rejects(conectarWifiConContrasena("Casa", "secreto"), /No se pudo activar la conexión Wi-Fi/)
})

test("traduce errores de falta de secreto y propaga fallos al arrancar o comunicar el proceso", async () => {
  assert.equal(faltaSecretoWifi(new Error("Secrets were required, but not provided")), true)
  assert.equal(faltaSecretoWifi("802-11-wireless-security.psk --ask no se ha proporcionado"), true)
  assert.equal(faltaSecretoWifi("conexión rechazada"), false)

  crearFalla = new Error("sin nmcli")
  await assert.rejects(conectarWifiConContrasena("Casa", "secreto"), /sin nmcli/)
  crearFalla = null
  comunicarFalla = new Error("proceso desaparecido")
  await assert.rejects(conectarWifiConContrasena("Casa", "secreto"), /proceso desaparecido/)

  resultadoComando = Promise.reject(new Error("nmcli falló"))
  await assert.rejects(conectarWifi("Casa"), /nmcli falló/)
})
