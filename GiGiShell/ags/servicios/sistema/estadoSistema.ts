import { execAsync } from "ags/process"
import AstalNetwork from "gi://AstalNetwork"
import AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { cargarJson } from "../almacenamiento/json"
import { leerIntencionBluetooth, vigilarEstadoBluetooth } from "../bluetooth/restauracion"

const RUTA = `${GLib.get_user_config_dir()}/gigishell/system_state.json`
let iniciado = false

/** Comparte con inicializador/init.sh el estado de las radios y del altavoz de la sesión. */
export function iniciarEstadoSistema() {
  if (iniciado) return
  iniciado = true

  const guardado = cargarJson<{ wifi?: unknown; bluetooth?: unknown }>(RUTA, {}, "estadoSistema")
  let temporizador: number | null = null
  const programarGuardado = (demora: number) => {
    if (temporizador !== null) GLib.source_remove(temporizador)
    temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, demora, () => {
      temporizador = null
      try {
        GLib.mkdir_with_parents(GLib.path_get_dirname(RUTA), 0o755)
        const altavoz = AstalWp.get_default()?.audio?.defaultSpeaker
        GLib.file_set_contents(RUTA, JSON.stringify({
          wifi: AstalNetwork.get_default()?.wifi?.enabled ?? true,
          bluetooth: leerIntencionBluetooth(),
          volume: altavoz?.volume ?? 0.5,
          mute: altavoz?.mute ?? false,
        }))
      } catch (error) {
        console.warn("[estadoSistema] No se pudo guardar:", error)
      }
      return GLib.SOURCE_REMOVE
    })
  }
  const guardarConEspera = () => programarGuardado(2000)

  try {
    AstalNetwork.get_default()?.wifi?.connect("notify::enabled", guardarConEspera)
  } catch (error) {
    console.warn("[estadoSistema] No se pudo vigilar el Wi-Fi:", error)
  }
  try {
    vigilarEstadoBluetooth(typeof guardado.bluetooth === "boolean" ? guardado.bluetooth : null, () => programarGuardado(0))
  } catch (error) {
    console.warn("[estadoSistema] No se pudo vigilar el Bluetooth:", error)
  }
  try {
    const audio = AstalWp.get_default()?.audio
    if (audio) {
      let altavoz: AstalWp.Endpoint | null = null
      let senales: number[] = []
      const vigilarAltavoz = () => {
        const actual = audio.defaultSpeaker ?? null
        if (altavoz === actual) return
        if (altavoz) for (const id of senales) altavoz.disconnect(id)
        altavoz = actual
        senales = []
        if (altavoz) {
          senales.push(altavoz.connect("notify::volume", guardarConEspera))
          senales.push(altavoz.connect("notify::mute", guardarConEspera))
        }
      }
      vigilarAltavoz()
      audio.connect("notify::default-speaker", () => {
        vigilarAltavoz()
        guardarConEspera()
      })
    }
  } catch (error) {
    console.warn("[estadoSistema] No se pudo vigilar el altavoz:", error)
  }

  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    void restaurarWifi(guardado.wifi)
    return GLib.SOURCE_REMOVE
  })
}

async function restaurarWifi(guardado: unknown) {
  if (typeof guardado !== "boolean") return
  try {
    const wifi = AstalNetwork.get_default()?.wifi
    if (wifi && wifi.enabled !== guardado) {
      await execAsync(["nmcli", "radio", "wifi", guardado ? "on" : "off"])
    }
  } catch (error) {
    console.warn("[estadoSistema] No se pudo restaurar el Wi-Fi:", error)
  }
}
