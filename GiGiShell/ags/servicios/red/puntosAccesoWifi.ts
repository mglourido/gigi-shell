import { createBinding } from "ags"
import AstalNetwork from "gi://AstalNetwork"
import { crearCicloVida } from "../../utilidades/cicloVida"

export const observarIntensidadPuntoWifi = (punto: AstalNetwork.AccessPoint) =>
  createBinding(punto, "strength")

/** Red de la sesión para el selector Wi-Fi. Las suscripciones viven lo que dura su vista. */
export function observarPuntosAccesoWifi() {
  const red = AstalNetwork.get_default()
  const wifi = red.wifi
  if (!wifi) return null
  const ciclo = crearCicloVida()
  return {
    habilitado: createBinding(wifi, "enabled"),
    listar: () => wifi.get_access_points(),
    activo: () => wifi.activeAccessPoint ?? null,
    hayPortal: () => red.connectivity === AstalNetwork.Connectivity.PORTAL,
    alCambiarPuntos: (fn: () => void) =>
      ciclo.conectarSenales(wifi, ["notify::access-points", "notify::active-access-point"], fn),
    alCambiarRadio: (fn: () => void) => ciclo.conectarSenales(wifi, ["notify::enabled"], fn),
    alCambiarConectividad: (fn: () => void) => ciclo.conectarSenales(red, ["notify::connectivity"], fn),
  }
}
