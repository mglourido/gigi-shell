import AstalNetwork from "gi://AstalNetwork"
import NM from "gi://NM"

// Perfiles Wi-Fi guardados en NetworkManager, leídos del cliente libnm que ya está cargado en
// memoria (el mismo de `estadoWifi.ts`). Antes eran `nmcli connection show` más un `nmcli -g`
// POR PERFIL, o sea N+1 procesos cada vez que se abría el menú, al terminar un rescan y en cada
// cambio de conectividad.

function perfilesInalambricos() {
  return AstalNetwork.get_default().client.get_connections()
    .filter((conexion) => conexion.get_setting_wireless() !== null)
}

function ssidDe(conexion: NM.Connection): string {
  const bytes = conexion.get_setting_wireless()?.get_ssid()
  return bytes ? NM.utils_ssid_to_utf8(bytes.get_data()) : ""
}

/** SSID de los perfiles Wi-Fi guardados: sin repetidos y ordenados, para poder comparar dos lecturas. */
export function ssidsGuardados(): string[] {
  return [...new Set(perfilesInalambricos().map(ssidDe).filter(Boolean))].sort()
}

/** UUID de los perfiles de `ssid` cuya gestión de claves (`key-mgmt`) es una de `seguridades`. */
export function perfilesConSeguridadPara(ssid: string, seguridades: string[]): string[] {
  return perfilesInalambricos()
    .filter((conexion) => ssidDe(conexion) === ssid
      && seguridades.includes(conexion.get_setting_wireless_security()?.get_key_mgmt() ?? ""))
    .map((conexion) => conexion.get_uuid())
}

/** UUID de candidatos guardados para una red 802.1X. */
export function perfilesEmpresarialesPara(ssid: string): string[] {
  return perfilesConSeguridadPara(ssid, ["wpa-eap", "wpa-eap-suite-b-192"])
}
