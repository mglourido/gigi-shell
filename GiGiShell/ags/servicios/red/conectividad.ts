import AstalNetwork from "gi://AstalNetwork"
import GLib from "gi://GLib"
import type { crearCicloVida } from "../../utilidades/cicloVida"
import { determinarTipoRed, type TipoRed } from "./tipoConexion"
import { observarEstadoWifi } from "./estadoWifi"

type CalidadRed = "connected" | "portal" | "limited" | "offline"

export interface EstadoConexion {
  tipo: TipoRed
  calidad: CalidadRed
  ssid: string
  intensidad: number
}

// NetworkManager puede activar el enlace antes de completar su primer chequeo.
let comprobacionInicialLanzada = false

// Tras iniciar sesión en un portal, NetworkManager puede tardar varios minutos en
// detectarlo. El sondeo se comparte entre monitores y solo dura en PORTAL o LIMITED.
const INTERVALO_PORTAL_S = 10
let sondeoPortal = 0
let chequeoEnCurso = false
let vigilanciaPortalInstalada = false

function vigilarPortal(red: AstalNetwork.Network) {
  if (vigilanciaPortalInstalada) return
  vigilanciaPortalInstalada = true
  const C = AstalNetwork.Connectivity
  const pendiente = () => red.connectivity === C.PORTAL || red.connectivity === C.LIMITED
  const chequear = () => {
    if (chequeoEnCurso) return
    chequeoEnCurso = true
    try {
      red.client.check_connectivity_async(null, (_cliente, resultado) => {
        chequeoEnCurso = false
        try { red.client.check_connectivity_finish(resultado) }
        catch (error) { console.warn("No se pudo recomprobar la conectividad:", error) }
      })
    } catch (error) {
      chequeoEnCurso = false
      console.warn("No se pudo iniciar la recomprobación de conectividad:", error)
    }
  }
  const revisar = () => {
    if (pendiente() && !sondeoPortal) {
      sondeoPortal = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, INTERVALO_PORTAL_S, () => {
        if (!pendiente()) { sondeoPortal = 0; return GLib.SOURCE_REMOVE }
        chequear()
        return GLib.SOURCE_CONTINUE
      })
    } else if (!pendiente() && sondeoPortal) {
      GLib.source_remove(sondeoPortal)
      sondeoPortal = 0
    }
  }
  red.connect("notify::connectivity", revisar)
  revisar()
}

export function crearObservadorConexion() {
  const red = AstalNetwork.get_default()
  const P = AstalNetwork.Primary
  const C = AstalNetwork.Connectivity
  const DS = AstalNetwork.DeviceState
  const estadoWifi = observarEstadoWifi()

  const calcularTipo = (wifiActiva: boolean) => {
    const primaria = red.primary === P.WIRED ? "wired" : red.primary === P.WIFI ? "wifi" : "unknown"
    return determinarTipoRed(primaria, red.wired?.state === DS.ACTIVATED, wifiActiva)
  }
  const calcularCalidad = (tipo: TipoRed): CalidadRed => {
    if (tipo === "none") return "offline"
    if (red.connectivity === C.PORTAL) return "portal"
    if (red.connectivity === C.LIMITED || red.connectivity === C.NONE) return "limited"
    return "connected"
  }
  const leer = (): EstadoConexion => {
    const { conectada, ssid, intensidad } = estadoWifi.get()
    const tipo = calcularTipo(conectada)
    return { tipo, calidad: calcularCalidad(tipo), ssid, intensidad }
  }

  const comprobarConectividadInicial = () => {
    if (comprobacionInicialLanzada || calcularTipo(estadoWifi.get().conectada) === "none") return
    if (red.connectivity !== C.UNKNOWN && red.connectivity !== C.NONE) return
    comprobacionInicialLanzada = true
    try {
      red.client.check_connectivity_async(null, (_cliente, resultado) => {
        try { red.client.check_connectivity_finish(resultado) }
        catch (error) { console.warn("No se pudo comprobar la conectividad inicial:", error) }
      })
    } catch (error) {
      console.warn("No se pudo iniciar la comprobación de conectividad:", error)
    }
  }

  const suscribir = (cicloVida: ReturnType<typeof crearCicloVida>, actualizar: () => void) => {
    const actualizarEnlace = () => {
      actualizar()
      comprobarConectividadInicial()
    }
    let desconectarCable: (() => void) | null = null
    const enlazarCable = () => {
      desconectarCable?.()
      desconectarCable = red.wired
        ? cicloVida.conectarSenales(red.wired, ["notify::state", "notify::internet"], actualizarEnlace)
        : null
    }
    enlazarCable()
    cicloVida.suscribir(estadoWifi, actualizarEnlace)
    cicloVida.conectarSenales(red, ["notify::connectivity", "notify::primary"], actualizar)
    cicloVida.conectarSenales(red, ["notify::wired"], () => {
      enlazarCable()
      actualizarEnlace()
    })
    comprobarConectividadInicial()
    vigilarPortal(red)
  }

  return { leer, suscribir }
}
