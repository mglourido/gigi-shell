import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const perfil = (ssid: string | null, clave: string | null, uuid: string) => ({
  get_setting_wireless: () => ({ get_ssid: () => (ssid === null ? null : { get_data: () => new TextEncoder().encode(ssid) }) }),
  get_setting_wireless_security: () => (clave === null ? null : { get_key_mgmt: () => clave }),
  get_uuid: () => uuid,
})
const cable = { get_setting_wireless: () => null }
const conexiones = [
  cable, perfil("RedUni", "wpa-eap", "1"), perfil("RedUni", "wpa-psk", "2"), perfil("Abierta", null, "3"),
  perfil(null, "wpa-psk", "4"),
]
simular({
  "gi://AstalNetwork": { default: { get_default: () => ({ client: { get_connections: () => conexiones } }) } },
  "gi://NM": { default: { utils_ssid_to_utf8: (b: Uint8Array) => new TextDecoder().decode(b) } },
})
const { perfilesConSeguridadPara, ssidsGuardados } = await import("../../../../ags/servicios/red/perfilesWifi.ts")

test("redes guardadas sin repetir, sin cables ni SSID vacíos", () => {
  assert.deepEqual(ssidsGuardados(), ["Abierta", "RedUni"])
})

test("solo los perfiles de esa red con esa gestión de claves", () => {
  assert.deepEqual(perfilesConSeguridadPara("RedUni", ["wpa-eap"]), ["1"])
  assert.deepEqual(perfilesConSeguridadPara("Abierta", ["wpa-eap", "wpa-psk"]), [])
})
