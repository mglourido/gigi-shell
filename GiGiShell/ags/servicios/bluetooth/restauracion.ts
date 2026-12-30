import AstalBluetooth from "gi://AstalBluetooth"
import GLib from "gi://GLib"
import { alReanudar } from "../sistema/reanudacion"
import { apagadoConfirmado } from "./estadoAdaptador"
import { reabrirVentanaRestauracion, resolverRestauracionBluetooth, valorBluetoothParaGuardar } from "./estadoInicio"
import { leerEstadoEnergiaAdaptador, setBluetoothPower, vigilarBloqueoRadioBluetooth } from "./energiaAdaptador"

let intencionBluetooth: boolean | null = null
let restauracionBluetoothCompletada = true
let restauracionBluetoothEnCurso = false

// BlueZ puede activar el adaptador después de registrarlo. La espera empieza con su alta.
const BT_SETTLE_MS = 5000
let bluetoothAsentado = false
let temporizadorAsentadoBt: number | null = null
/** Última generación vista del adaptador; su alta reabre la ventana de restauración. */
let habiaAdaptadorBluetooth = false

function armarAsentadoBluetooth() {
  if (bluetoothAsentado || temporizadorAsentadoBt !== null) return
  if (!AstalBluetooth.get_default()?.adapter) return
  temporizadorAsentadoBt = GLib.timeout_add(GLib.PRIORITY_DEFAULT, BT_SETTLE_MS, () => {
    temporizadorAsentadoBt = null
    bluetoothAsentado = true
    // Reevalúa: si el estado ya coincidía y solo faltaba asentarse, esto la cierra.
    void restaurarEstadoInicialBluetooth()
    return GLib.SOURCE_REMOVE
  })
}

function finalizarRestauracionBluetooth(intencion?: boolean) {
  bluetoothAsentado = true
  if (temporizadorAsentadoBt !== null) {
    GLib.source_remove(temporizadorAsentadoBt)
    temporizadorAsentadoBt = null
  }
  restauracionBluetoothCompletada = true
  if (intencion !== undefined) intencionBluetooth = intencion
}

function rearmarRestauracionBluetooth() {
  const ventana = reabrirVentanaRestauracion(intencionBluetooth)
  if (temporizadorAsentadoBt !== null) {
    GLib.source_remove(temporizadorAsentadoBt)
    temporizadorAsentadoBt = null
  }
  restauracionBluetoothCompletada = ventana.completada
  bluetoothAsentado = ventana.asentado
  // Con intención nula las dos llamadas son no-ops: la ventana nace ya cerrada.
  armarAsentadoBluetooth()
  void restaurarEstadoInicialBluetooth()
}

// Invalida las lecturas de `PowerState` en vuelo cuando llega un cambio posterior.
let turnoApagadoBluetooth = 0

function registrarEstadoBluetoothConfirmado() {
  const bluetooth = AstalBluetooth.get_default()
  const adaptador = bluetooth?.adapter
  if (!restauracionBluetoothCompletada || !adaptador) return
  const turno = ++turnoApagadoBluetooth
  if (bluetooth.isPowered) {
    intencionBluetooth = true
    return
  }
  // BlueZ también emite Powered=false justo antes de reiniciar un adaptador.
  void leerEstadoEnergiaAdaptador(adaptador).then((estado) => {
    const actual = AstalBluetooth.get_default()
    if (turno !== turnoApagadoBluetooth || !restauracionBluetoothCompletada) return
    if (actual?.adapter !== adaptador || actual.isPowered || !apagadoConfirmado(estado)) return
    intencionBluetooth = false
    alCambiar()
  })
}

async function restaurarEstadoInicialBluetooth() {
  if (restauracionBluetoothCompletada || restauracionBluetoothEnCurso) return

  const bluetooth = AstalBluetooth.get_default()
  const estado = resolverRestauracionBluetooth(
    intencionBluetooth,
    !!bluetooth?.adapter,
    bluetooth?.isPowered ?? false,
    bluetoothAsentado,
  )
  if (estado.completada) {
    restauracionBluetoothCompletada = true
    return
  }
  if (estado.accion === null) return

  restauracionBluetoothEnCurso = true
  try {
    await setBluetoothPower(estado.accion, false)
  } finally {
    restauracionBluetoothEnCurso = false
    const bluetoothActual = AstalBluetooth.get_default()
    const estadoActual = resolverRestauracionBluetooth(
      intencionBluetooth,
      !!bluetoothActual?.adapter,
      bluetoothActual?.isPowered ?? false,
      bluetoothAsentado,
    )
    if (estadoActual.completada) {
      restauracionBluetoothCompletada = true
      registrarEstadoBluetoothConfirmado()
      alCambiar()
    }
  }
}

export function fijarEnergiaBluetooth(objetivo: boolean) {
  // La acción explícita sustituye el estado guardado y cierra la ventana de restauración.
  finalizarRestauracionBluetooth(objetivo)
  return setBluetoothPower(objetivo)
}

let alCambiar = () => {}

export function leerIntencionBluetooth(): boolean | null {
  const bluetooth = AstalBluetooth.get_default()
  return valorBluetoothParaGuardar(
    intencionBluetooth,
    restauracionBluetoothCompletada,
    !!bluetooth?.adapter,
    bluetooth?.isPowered ?? false,
  )
}

export function vigilarEstadoBluetooth(intencion: boolean | null, cambio: () => void) {
  intencionBluetooth = intencion
  restauracionBluetoothCompletada = intencion === null
  alCambiar = cambio
  const bt = AstalBluetooth.get_default()
  if (bt) {
    const sincronizar = () => {
      const hayAdaptador = !!bt.adapter
      if (hayAdaptador !== habiaAdaptadorBluetooth) {
        habiaAdaptadorBluetooth = hayAdaptador
        if (hayAdaptador) rearmarRestauracionBluetooth()
      }
      armarAsentadoBluetooth()
      void restaurarEstadoInicialBluetooth()
      registrarEstadoBluetoothConfirmado()
      cambio()
    }
    bt.connect("notify::is-powered", sincronizar)
    bt.connect("notify::adapter", sincronizar)
    bt.connect("adapter-added", sincronizar)
    // Si desaparece apagado, is-powered sigue en false y no avisa de la baja.
    bt.connect("adapter-removed", sincronizar)
    alReanudar(rearmarRestauracionBluetooth)
    vigilarBloqueoRadioBluetooth(rearmarRestauracionBluetooth)
  }

  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    habiaAdaptadorBluetooth = !!AstalBluetooth.get_default()?.adapter
    armarAsentadoBluetooth()
    void restaurarEstadoInicialBluetooth()
    registrarEstadoBluetoothConfirmado()
    return GLib.SOURCE_REMOVE
  })
}
