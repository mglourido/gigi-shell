import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { calendarVisible } from "../../../estado/shell"
import { abrirEnTerminal } from "../../../utilidades/abrirTerminal"
import { observarMutacionesLocales } from "../estado.ts"
import { RUTA_CREDENCIALES, hayCuentaConfigurada } from "./autenticacion.ts"
import { establecerEstadoSync, sincronizar, sincronizarTrasEdicion } from "./sincronizacion.ts"

const RUTA_AUTH = `${GLib.get_user_config_dir()}/ags/scripts/google-calendar-auth.sh`
const INTERVALO_PANEL_S = 60
const REBOTE_MUTACION_MS = 800
const REBOTE_CONEXION_MS = 2000

let ultimoLanzamiento = -Infinity
let refresco = 0
let reboteMutacion = 0
let vigilante: Gio.FileMonitor | null = null
let iniciado = false

export function conectarOActualizar(): void {
  if (hayCuentaConfigurada()) {
    void sincronizar({ manual: true })
    return
  }

  // La terminal puede quedar abierta tras el script, así que solo se filtra el doble clic.
  const ahora = GLib.get_monotonic_time() / 1000
  if (ahora - ultimoLanzamiento < REBOTE_CONEXION_MS) return
  ultimoLanzamiento = ahora
  abrirEnTerminal(RUTA_AUTH, "google-calendar")
    .catch(() => {})
    .finally(() => {
      if (hayCuentaConfigurada()) void sincronizar({ manual: true })
      else establecerEstadoSync({ fase: "sin-configurar" })
    })
}

function actualizarRefresco(): void {
  if (calendarVisible.get() && hayCuentaConfigurada()) {
    if (refresco) return
    refresco = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, INTERVALO_PANEL_S, () => {
      if (!calendarVisible.get() || !hayCuentaConfigurada()) {
        refresco = 0
        return GLib.SOURCE_REMOVE
      }
      void sincronizar({ periodico: true })
      return GLib.SOURCE_CONTINUE
    })
  } else if (refresco) {
    GLib.source_remove(refresco)
    refresco = 0
  }
}

/** El shell instala un solo vigilante y una sola suscripción, aunque haya varios monitores. */
export function iniciarGoogleCalendar(): void {
  if (iniciado) return
  iniciado = true
  calendarVisible.subscribe(() => {
    actualizarRefresco()
    if (calendarVisible.get()) void sincronizar()
  })
  actualizarRefresco()

  observarMutacionesLocales(() => {
    if (!hayCuentaConfigurada()) return
    if (reboteMutacion) GLib.source_remove(reboteMutacion)
    reboteMutacion = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REBOTE_MUTACION_MS, () => {
      reboteMutacion = 0
      void sincronizarTrasEdicion()
      return GLib.SOURCE_REMOVE
    })
  })

  try {
    vigilante = Gio.File.new_for_path(RUTA_CREDENCIALES).monitor_file(Gio.FileMonitorFlags.NONE, null)
    vigilante.connect("changed", (_m, _f, _o, tipo) => {
      if (tipo !== Gio.FileMonitorEvent.CHANGES_DONE_HINT
        && tipo !== Gio.FileMonitorEvent.CREATED
        && tipo !== Gio.FileMonitorEvent.DELETED) return
      actualizarRefresco()
      if (hayCuentaConfigurada()) void sincronizar({ manual: true })
      else establecerEstadoSync({ fase: "sin-configurar" })
    })
  } catch (error) {
    console.warn("[google-calendar] no se pudo vigilar las credenciales:", error)
  }
}
