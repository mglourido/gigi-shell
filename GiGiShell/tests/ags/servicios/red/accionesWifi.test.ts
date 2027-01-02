import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const comandos: string[][] = []
let resultadoComando: Promise<string> = Promise.resolve("")
let crearFalla: Error | null = null
let comunicarFalla: Error | null = null
let respuestaProceso = { correcto: true, stderr: "" }
const procesos: Array<{ argv: string[]; banderas: number; entrada: string }> = []
const Gio = {
  SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_PIPE: 4 },
  Subprocess: {
    new: (argv: string[], banderas: number) => {
      if (crearFalla) throw crearFalla
      const datos = { argv, banderas, entrada: "" }
      procesos.push(datos)
      const proceso = {
        communicate_utf8_async: (entrada: string, _cancelable: null, hecho: (proc: unknown, resultado: unknown) => void) => {
          datos.entrada = entrada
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
  "ags/process": { execAsync: (argv: string[]) => { comandos.push(argv); return resultadoComando } },
  "gi://Gio": { default: Gio },
  "../../utilidades/prioridadNormal": { prioridadNormal: (argv: string[]) => argv },
})

const {
  activarPerfilWifi, abrirEditorRed, abrirPortalCautivo, comprobarConectividadRed,
  conectarWifi, conectarWifiConContrasena, escanearWifi, faltaSecretoWifi, fijarRadioWifi,
} = await import("../../../../ags/servicios/red/accionesWifi.ts")

beforeEach(() => {
  comandos.length = 0
  procesos.length = 0
  resultadoComando = Promise.resolve("")
  crearFalla = null
  comunicarFalla = null
  respuestaProceso = { correcto: true, stderr: "" }
})

test("nmcli usa timeout solo en conexiones y perfiles", async () => {
  await fijarRadioWifi(false)
  await escanearWifi()
  await comprobarConectividadRed()
  await conectarWifi("Red de prueba")
  await activarPerfilWifi("uuid-seguro")
  await abrirEditorRed()
  await abrirPortalCautivo()

  assert.deepEqual(comandos, [
    ["nmcli", "radio", "wifi", "off"],
    ["nmcli", "device", "wifi", "rescan"],
    ["nmcli", "networking", "connectivity", "check"],
    ["timeout", "15", "nmcli", "device", "wifi", "connect", "Red de prueba"],
    ["timeout", "20", "nmcli", "connection", "up", "uuid", "uuid-seguro"],
    ["nm-connection-editor"],
    ["xdg-open", "http://nmcheck.gnome.org/check_network_status.txt"],
  ])
})

test("un secreto solo entra por stdin y los fallos de nmcli se preservan", async () => {
  await conectarWifiConContrasena("Casa inventada", "clave con espacios")
  assert.deepEqual(procesos, [{
    argv: ["timeout", "20", "nmcli", "--ask", "device", "wifi", "connect", "Casa inventada"],
    banderas: 1 | 2 | 4,
    entrada: "clave con espacios\n",
  }])
  assert.equal(JSON.stringify(procesos[0].argv).includes("clave con espacios"), false)

  respuestaProceso = { correcto: false, stderr: "  Se necesitan secretos, pero no se han proporcionado  " }
  await assert.rejects(conectarWifiConContrasena("Casa", "secreto"), /Se necesitan secretos, pero no se han proporcionado$/)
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
