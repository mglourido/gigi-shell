/**
 * Lógica pura para interpretar lo que BlueZ dice del adaptador (sin GTK ni D-Bus, con test).
 */

/**
 * ¿El `PowerState` leído de BlueZ confirma un apagado de verdad?
 *
 * Cuando el kernel reinicia un dongle USB (aquí, el RTL8761BU se cuelga en el comando HCI del
 * escaneo y `btusb` hace «Resetting usb device»), BlueZ emite `Powered: false` **con el adaptador
 * todavía registrado y `PowerState` aún en `on`**, y unos milisegundos después lo da de baja
 * (`InterfacesRemoved`). Medido con `dbus-monitor` sobre `org.bluez`. Ese `Powered: false` no es
 * un apagado de nadie: es el adaptador desapareciendo. Un apagado real (bluetoothctl, blueman,
 * el propio shell) pasa por `on-disabling` y deja `PowerState: off`.
 *
 * @param estadoEnergia `PowerState` leído, `null` si este BlueZ no publica la propiedad (anterior
 *   a 5.64: se conserva el comportamiento de antes y el apagado se da por bueno) o `undefined`
 *   si la lectura falló por otro motivo (el objeto ya no existe: era una baja).
 */
export function apagadoConfirmado(estadoEnergia: string | null | undefined): boolean {
  if (estadoEnergia === null) return true
  return estadoEnergia === "off" || estadoEnergia === "off-blocked"
}

/**
 * ¿El error de `StartDiscovery` es `org.bluez.Error.InProgress`?
 *
 * Ojo: BlueZ no lo devuelve solo cuando el mismo cliente ya tiene un descubrimiento en marcha;
 * es también su respuesta genérica (`btd_error_busy`) cuando el kernel no consigue arrancarlo, y
 * eso es lo que llega cuando el controlador se cuelga. Por eso no basta para dar el escaneo por
 * activo: hay que mirar además `discovering`.
 */
export function esRespuestaEnCurso(error: unknown): boolean {
  const mensaje = typeof (error as any)?.message === "string" ? (error as any).message : String(error)
  return mensaje.includes("org.bluez.Error.InProgress")
}
