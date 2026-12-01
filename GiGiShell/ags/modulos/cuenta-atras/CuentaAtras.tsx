// modulos/cuenta-atras/CuentaAtras.tsx
//
// Cuenta atrás del BOTÓN DE ENCENDIDO físico: «Apagando el equipo en 5…», con
// «Vuelve a pulsar el botón de encendido para cancelar».
//
// Esta ventana SOLO PINTA. Quien lleva la cuenta y ejecuta la acción es
// hypr/gigishell/boton-apagado.lua (un hl.timer), porque la segunda pulsación y
// la tapa del portátil tienen que consultar el estado dentro de los 100 ms de un
// callback de Hyprland, y preguntarle a este proceso no cabe ahí. Por eso:
//   · `ags request cuenta-atras …` la abre (lo manda el Lua; formato en ./puente.ts);
//   · `ags request cuenta-atras-cerrar …` la cierra (el Lua, al cancelar o ejecutar);
//   · «Cancelar» / Esc no se cierran solos: le piden al Lua que cancele
//     (`GiGiShell.boton_cancelar()`), y es el Lua quien cierra — si lo cerrásemos
//     aquí sin más, la acción saldría igual al llegar a 0 con la ventana ya quitada.
//
// El número se calcula contra el reloj monotónico, no contando ticks: un tick que
// llegue tarde no puede alargar la cuenta que se ve respecto a la que corre en Lua.
// Y hay un cierre de seguridad a los `segundos + MARGEN_CIERRE_MS`: si el Lua no
// llega a mandar el cierre (un `hyprctl reload` a media cuenta cancela su timer),
// la ventana no se queda puesta para siempre.
//
// La abre también el APAGADO PREVENTIVO por batería (hypr/scripts/apagado-preventivo.sh).
// Código de AGS: importa mostrarCuentaAtras. Desde fuera de AGS: ./puente.ts. Lo que
// cambia por llamador llega en los parámetros; este archivo no conoce a ninguno.
//
// Con dos cuentas a la vez queda visible la que termina más tarde: la otra sigue
// corriendo en su dueño, y su cierre no puede quitar la visible porque lleva otro id.
import { createComputed, createState, onCleanup } from "ags"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import app from "ags/gtk4/app"
import GLib from "gi://GLib"
import AstalHyprland from "gi://AstalHyprland"
import { anchoFisico, hzDeWidget, intervaloPorPixel } from "../../utilidades/fpsRecorrido"

const MARGEN_CIERRE_MS = 2500
/** Cadencia de arranque, solo hasta que la barra tiene ancho y se puede calcular la justa. */
const TICK_INICIAL_MS = 50

interface DescripcionAccion { icono: string; texto: string }

// Sólo las acciones que el Lua protege con cuenta atrás (CON_CUENTA_ATRAS).
const ACCIONES: Record<string, DescripcionAccion> = {
  apagar: { icono: "󰐥", texto: "Apagando el equipo" },
  reiniciar: { icono: "󰜉", texto: "Reiniciando el equipo" },
  suspender: { icono: "󰏤", texto: "Suspendiendo el equipo" },
  hibernar: { icono: "󰒲", texto: "Hibernando el equipo" },
  cerrarSesion: { icono: "󰍃", texto: "Cerrando la sesión" },
}

export interface OpcionesCuentaAtras {
  /** Clave de ACCIONES. */
  accion: string
  segundos: number
  /** Identifica al dueño: cerrarCuentaAtras solo cierra la cuenta con su mismo id. */
  id: string
  ayuda: string
  /** Pide cancelar a quien lleva la cuenta. Si falla, el overlay sigue: la acción también. */
  cancelar: () => unknown
}

interface CuentaActiva {
  accion: DescripcionAccion
  id: string
  ayuda: string
  cancelar: () => unknown
  /** Monotónico, en µs (GLib.get_monotonic_time). */
  fin: number
  totalUs: number
  /** Conector del monitor enfocado al abrirla: sólo esa ventana coge el teclado. */
  monitor: string
}

const [cuenta, setCuenta] = createState<CuentaActiva | null>(null)
const [restanteUs, setRestanteUs] = createState(0)

let tick: number | null = null
let tickAjustado = false
let cierreSeguridad: number | null = null
/** Las barras de todas las ventanas (una por monitor): la cadencia la pide la más exigente. */
const barras = new Set<Gtk.ProgressBar>()

/**
 * La barra se vacía de forma lineal: una actualización por píxel físico que recorre es todo lo
 * que se puede ver (5 s sobre 450 px = 90 por segundo; 60 s = 8). Hasta que alguna barra tiene
 * ancho no se sabe cuánto es, y se arranca a `TICK_INICIAL_MS`.
 */
function programarTick(fin: number, totalUs: number, intervaloMs: number) {
  if (tick !== null) clearInterval(tick)
  tick = setInterval(() => {
    setRestanteUs(Math.max(0, fin - GLib.get_monotonic_time()))
    if (tickAjustado) return
    let intervalo = 0
    for (const barra of barras) {
      const ancho = anchoFisico(barra)
      if (ancho <= 0) continue
      const justo = intervaloPorPixel(ancho / (totalUs / 1e6), hzDeWidget(barra))
      intervalo = intervalo ? Math.min(intervalo, justo) : justo
    }
    if (!intervalo) return
    tickAjustado = true
    if (intervalo !== intervaloMs) programarTick(fin, totalUs, intervalo)
  }, intervaloMs)
}

function pararTemporizadores() {
  if (tick !== null) clearInterval(tick)
  if (cierreSeguridad !== null) clearTimeout(cierreSeguridad)
  tick = cierreSeguridad = null
}

function monitorEnfocado(): string {
  try {
    return AstalHyprland.get_default()?.get_focused_monitor()?.name ?? ""
  } catch (_) {
    return ""
  }
}

/** Abre (o reinicia) la cuenta atrás. Devuelve false si la acción no se conoce. */
export function mostrarCuentaAtras({ accion, segundos, id, ayuda, cancelar }: OpcionesCuentaAtras): boolean {
  const descripcion = ACCIONES[accion]
  if (!descripcion || !Number.isFinite(segundos) || segundos <= 0) return false
  const totalUs = Math.round(segundos * 1_000_000)
  const fin = GLib.get_monotonic_time() + totalUs
  const activa = cuenta.get()
  if (activa && activa.id !== id && activa.fin > fin) return true
  pararTemporizadores()
  setRestanteUs(totalUs)
  setCuenta({ accion: descripcion, id, ayuda, cancelar, fin, totalUs, monitor: monitorEnfocado() })
  tickAjustado = false
  programarTick(fin, totalUs, TICK_INICIAL_MS)
  cierreSeguridad = setTimeout(() => cerrarCuentaAtras(id), segundos * 1000 + MARGEN_CIERRE_MS)
  return true
}

export function cerrarCuentaAtras(id: string) {
  if (cuenta.get()?.id !== id) return
  pararTemporizadores()
  setCuenta(null)
}

/** «Cancelar» / Esc: se lo pide a quien tiene la cuenta, y cierra solo si lo ha aceptado. */
async function pedirCancelacion() {
  const c = cuenta.get()
  if (!c) return
  try {
    await c.cancelar()
    cerrarCuentaAtras(c.id)
  } catch (e) {
    console.error("[cuenta-atras] no se pudo cancelar:", e)
  }
}

export default function CuentaAtras(monitorGdk: Gdk.Monitor) {
  const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor
  const conector = monitorGdk.get_connector() ?? ""
  const visible = cuenta((c) => c !== null)
  const segundos = restanteUs((us) => `${Math.ceil(us / 1_000_000)}`)
  const fraccion = createComputed(() => {
    const c = cuenta()
    return c ? restanteUs() / c.totalUs : 0
  })

  return (
    <window
      name="cuenta-atras"
      namespace="cuenta-atras"
      visible={visible}
      gdkmonitor={monitorGdk}
      layer={Astal.Layer.OVERLAY}
      anchor={TOP | BOTTOM | LEFT | RIGHT}
      exclusivity={Astal.Exclusivity.IGNORE}
      // Teclado EXCLUSIVO sólo en el monitor enfocado: con varias superficies
      // exclusivas a la vez no está claro cuál se lo queda. Mientras dura la
      // cuenta, Esc tiene que llegar aquí y no a la ventana que hubiera debajo.
      keymode={cuenta((c) =>
        c && (!c.monitor || c.monitor === conector) ? Astal.Keymode.EXCLUSIVE : Astal.Keymode.NONE)}
      application={app}
      cssClasses={["cuenta-atras-window"]}
    >
      <Gtk.EventControllerKey
        onKeyPressed={(_self, tecla) => {
          if (tecla === Gdk.KEY_Escape) {
            pedirCancelacion()
            return true
          }
          return false
        }}
      />
      <box cssClasses={["cuenta-atras-fondo"]} hexpand vexpand>
        <box
          cssClasses={["cuenta-atras-tarjeta"]}
          orientation={Gtk.Orientation.VERTICAL}
          halign={Gtk.Align.CENTER}
          valign={Gtk.Align.CENTER}
          hexpand
          spacing={10}
        >
          <label cssClasses={["cuenta-atras-icono"]} label={cuenta((c) => c?.accion.icono ?? "")} />
          <label cssClasses={["cuenta-atras-titulo"]} label={cuenta((c) => c ? `${c.accion.texto} en` : "")} />
          <label cssClasses={["cuenta-atras-numero"]} label={segundos} />
          <Gtk.ProgressBar
            cssClasses={["cuenta-atras-progreso"]}
            fraction={fraccion}
            $={(self: Gtk.ProgressBar) => {
              barras.add(self)
              onCleanup(() => barras.delete(self))
            }}
          />
          <label
            cssClasses={["cuenta-atras-ayuda"]}
            label={cuenta((c) => c?.ayuda ?? "")}
            wrap
            justify={Gtk.Justification.CENTER}
          />
          <button
            cssClasses={["cuenta-atras-cancelar"]}
            halign={Gtk.Align.CENTER}
            onClicked={pedirCancelacion}
          >
            <label label="Cancelar" />
          </button>
        </box>
      </box>
    </window>
  )
}
