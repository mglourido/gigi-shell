import { execAsync } from "ags/process"
import AstalBluetooth from "gi://AstalBluetooth"
import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { rutaAdaptador } from "./descubrimiento"

let bluetoothPowerChanging = false

function bluetoothPowerDelay(ms: number) {
  return new Promise<void>((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

function bluetoothPowerError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export async function setBluetoothPower(powered: boolean, notifyOnError = true) {
  if (bluetoothPowerChanging) return false
  if (!AstalBluetooth.get_default()?.adapter) return false
  bluetoothPowerChanging = true

  try {
    if (!powered) {
      await execAsync(["bluetoothctl", "power", "off"])
      return true
    }

    // Un dongle puede no estar sujeto a rfkill; no abortamos si el comando no
    // existe o no encuentra radios porque BlueZ aún puede encender el adaptador.
    try {
      await execAsync(["rfkill", "unblock", "bluetooth"])
    } catch (error) {
      console.warn(`No se pudo desbloquear Bluetooth con rfkill: ${bluetoothPowerError(error)}`)
    }

    // Al desbloquear algunos dongles el kernel inicia por sí mismo una transición
    // `off-enabling`; durante ese intervalo BlueZ responde Error.Busy. Otros USB
    // desaparecen unos segundos de BlueZ mientras se reenumeran y vuelven ya
    // encendidos. Dejamos que avance y comprobamos ambas vías en cada intento.
    await bluetoothPowerDelay(250)
    let lastError: unknown = new Error("BlueZ no encontró un controlador Bluetooth")
    for (let attempt = 0; attempt < 16; attempt++) {
      if (AstalBluetooth.get_default()?.isPowered) return true
      try {
        await execAsync(["bluetoothctl", "power", "on"])
        return true
      } catch (error) {
        lastError = error
        await bluetoothPowerDelay(350)
      }
    }
    if (AstalBluetooth.get_default()?.isPowered) return true
    throw lastError
  } catch (error) {
    console.error(`No se pudo ${powered ? "encender" : "apagar"} Bluetooth: ${bluetoothPowerError(error)}`)
    if (notifyOnError) {
      void avisarErrorBluetooth(powered)
    }
    return false
  } finally {
    bluetoothPowerChanging = false
  }
}

async function avisarErrorBluetooth(powered: boolean) {
  try {
    await execAsync([
      "notify-send",
      "-a", "Bluetooth",
      "Bluetooth",
      `No se pudo ${powered ? "encender" : "apagar"} el adaptador`,
    ])
  } catch {
    // El aviso es opcional, incluso si falta notify-send.
  }
}

export function vigilarBloqueoRadioBluetooth(alBloquear: () => void) {
  try {
    const bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, null)
    bus.signal_subscribe(
      "org.bluez",
      "org.freedesktop.DBus.Properties",
      "PropertiesChanged",
      null,
      "org.bluez.Adapter1",
      Gio.DBusSignalFlags.NONE,
      (_c, _s, _p, _i, _sig, params) => {
        const estado = params
          .get_child_value(1)
          .lookup_value("PowerState", GLib.VariantType.new("s"))
        if (estado?.get_string()[0] === "off-blocked") alBloquear()
      },
    )
  } catch (error) {
    console.warn(`No se pudo vigilar el bloqueo de radio Bluetooth: ${bluetoothPowerError(error)}`)
  }
}

/**
 * Lee el `PowerState` del adaptador de forma asíncrona: la cadena, `null` si este BlueZ no publica
 * la propiedad, o `undefined` si la lectura falla por otro motivo (el objeto ya no existe).
 */
export function leerEstadoEnergiaAdaptador(adaptador: AstalBluetooth.Adapter): Promise<string | null | undefined> {
  return new Promise((resolver) => {
    try {
      Gio.bus_get_sync(Gio.BusType.SYSTEM, null).call(
        "org.bluez", rutaAdaptador(adaptador), "org.freedesktop.DBus.Properties", "Get",
        new GLib.Variant("(ss)", ["org.bluez.Adapter1", "PowerState"]),
        GLib.VariantType.new("(v)"), Gio.DBusCallFlags.NONE, 2000, null,
        (conexion, resultado) => {
          try {
            const valor = conexion!.call_finish(resultado).get_child_value(0).get_variant()
            resolver(valor.get_string()[0])
          } catch (error) {
            const mensaje = bluetoothPowerError(error)
            resolver(/InvalidArgs|UnknownProperty/.test(mensaje) ? null : undefined)
          }
        },
      )
    } catch {
      resolver(undefined)
    }
  })
}
