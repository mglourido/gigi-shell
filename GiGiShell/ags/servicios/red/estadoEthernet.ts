import { createState } from "ags"
import AstalNetwork from "gi://AstalNetwork"
import NM from "gi://NM"

export interface ConexionEthernet {
  interfaz: string
  nombre: string
  /** Mb/s negociados por el enlace; 0 si NM no lo sabe. */
  velocidad: number
}

export interface EstadoEthernet {
  /** La red de NetworkManager entera (`nmcli networking`), no solo una radio. */
  redHabilitada: boolean
  /** Interfaces Ethernet físicas que hay en el equipo, conectadas o no. */
  dispositivos: number
  conectadas: ConexionEthernet[]
}

const [estadoEthernet, establecerEstadoEthernet] = createState<EstadoEthernet>({
  redHabilitada: true,
  dispositivos: 0,
  conectadas: [],
})

let cliente: NM.Client | null = null
// AstalNetwork solo expone UN dispositivo cableado (`network.wired`): para saber
// si el equipo puede tener varias conexiones Ethernet hay que mirar libnm.
const senalesPorDispositivo = new Map<NM.Device, number[]>()

function esEthernetFisico(dispositivo: NM.Device) {
  // `real` descarta los perfiles sin interfaz detrás; los veth de contenedores
  // tienen su propio tipo (VETH), así que no cuentan como un puerto del equipo.
  return dispositivo.get_device_type() === NM.DeviceType.ETHERNET && (dispositivo as any).real !== false
}

function leerConexion(dispositivo: NM.Device): ConexionEthernet | null {
  if (dispositivo.get_state() !== NM.DeviceState.ACTIVATED) return null
  const interfaz = dispositivo.get_iface() ?? ""
  return {
    interfaz,
    nombre: dispositivo.get_active_connection()?.get_id() || interfaz || "Ethernet",
    velocidad: dispositivo instanceof NM.DeviceEthernet ? dispositivo.get_speed() : 0,
  }
}

function actualizarEstadoEthernet() {
  if (!cliente) return
  try {
    const ethernet = cliente.get_devices().filter(esEthernetFisico)
    const siguiente: EstadoEthernet = {
      redHabilitada: cliente.networking_enabled,
      dispositivos: ethernet.length,
      conectadas: ethernet
        .map(leerConexion)
        .filter((c): c is ConexionEthernet => c !== null)
        .sort((a, b) => a.interfaz.localeCompare(b.interfaz)),
    }
    // Se publica solo si algo cambió: cada `set` reconstruye las filas de la lista.
    if (JSON.stringify(siguiente) !== JSON.stringify(estadoEthernet.get())) establecerEstadoEthernet(siguiente)
  } catch (error) {
    console.warn("No se pudo actualizar el estado Ethernet:", error)
  }
}

function enlazarDispositivos() {
  if (!cliente) return
  const actuales = new Set(cliente.get_devices().filter(esEthernetFisico))
  for (const [dispositivo, ids] of senalesPorDispositivo) {
    if (actuales.has(dispositivo)) continue
    for (const id of ids) { try { dispositivo.disconnect(id) } catch (_) { } }
    senalesPorDispositivo.delete(dispositivo)
  }
  for (const dispositivo of actuales) {
    if (senalesPorDispositivo.has(dispositivo)) continue
    senalesPorDispositivo.set(dispositivo, [
      dispositivo.connect("state-changed", actualizarEstadoEthernet),
      dispositivo.connect("notify::active-connection", actualizarEstadoEthernet),
    ])
  }
  actualizarEstadoEthernet()
}

/** Estado de todas las interfaces Ethernet, compartido por todos los monitores. */
export function observarEstadoEthernet() {
  if (!cliente) {
    cliente = AstalNetwork.get_default().client
    cliente.connect("device-added", enlazarDispositivos)
    cliente.connect("device-removed", enlazarDispositivos)
    cliente.connect("notify::networking-enabled", actualizarEstadoEthernet)
    enlazarDispositivos()
  }
  return estadoEthernet
}

/** Resiembra la foto al abrir la vista, por si se perdió alguna emisión. */
export function refrescarEstadoEthernet() {
  observarEstadoEthernet()
  enlazarDispositivos()
}

export function formatearVelocidadEnlace(mbps: number) {
  if (mbps <= 0) return ""
  return mbps >= 1000 ? `${mbps / 1000} Gb/s` : `${mbps} Mb/s`
}
