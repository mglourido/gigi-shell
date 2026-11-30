// modulos/confirmacion/Confirmacion.tsx — tarjeta «¿Seguro?» para acciones sin vuelta atrás.
//
// Mismo fondo y misma tarjeta que la cuenta atrás del botón de encendido (`cuenta-atras-*`, igual
// que hace `medicion-arranque`): es su pariente, la acción que aquella anuncia, aquí pendiente de un
// sí. Hoy la usa la desinstalación de Orion cuando ningún diálogo de contraseña de polkit va a hacer
// de confirmación (ver `modulos/orion/data/uninstall.ts`).
//
// Coste 0 en reposo: la ventana se construye al pedir confirmación, solo en el monitor enfocado, y
// se destruye al responder. Es una layer OVERLAY con teclado EXCLUSIVO, así que quien la pida debe
// haber apartado antes cualquier otra OVERLAY que le dispute el teclado (Orion lo hace).
//
// **No hay botón por defecto**: Intro no confirma. El foco nace en «Cancelar» y Esc cancela; lo
// único que confirma es pulsar el botón de la acción. Es justo para lo que existe: un clic o una
// tecla que se escapan no pueden desinstalar nada.

import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import AstalHyprland from "gi://AstalHyprland"

export interface OpcionesConfirmacion {
  /** Glifo Nerd Font. */
  icono: string
  titulo: string
  detalle: string
  /** Texto del botón que ejecuta la acción. */
  aceptar: string
}

let ventana: Gtk.Window | null = null
let responderActual: ((si: boolean) => void) | null = null

function cerrar(si: boolean) {
  const responder = responderActual
  responderActual = null
  if (ventana) {
    try { ventana.destroy() } catch (_) {}
    ventana = null
  }
  responder?.(si)
}

function monitorEnfocado(): Gdk.Monitor | undefined {
  const monitores = app.get_monitors()
  try {
    const nombre = AstalHyprland.get_default()?.get_focused_monitor()?.name
    const m = monitores.find((g) => g.get_connector() === nombre)
    if (m) return m
  } catch (_) {}
  return monitores[0]
}

function Tarjeta(monitor: Gdk.Monitor, o: OpcionesConfirmacion) {
  const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor
  const cancelar = (
    <button cssClasses={["cuenta-atras-cancelar"]} onClicked={() => cerrar(false)}>
      <label label="Cancelar" />
    </button>
  ) as Gtk.Button

  const win = (
    <window
      name="confirmacion"
      namespace="confirmacion"
      gdkmonitor={monitor}
      layer={Astal.Layer.OVERLAY}
      anchor={TOP | BOTTOM | LEFT | RIGHT}
      exclusivity={Astal.Exclusivity.IGNORE}
      keymode={Astal.Keymode.EXCLUSIVE}
      application={app}
      cssClasses={["cuenta-atras-window"]}
    >
      <Gtk.EventControllerKey
        onKeyPressed={(_self, tecla) => {
          if (tecla !== Gdk.KEY_Escape) return false
          cerrar(false)
          return true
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
          <label cssClasses={["cuenta-atras-icono"]} label={o.icono} />
          <label
            cssClasses={["cuenta-atras-titulo"]}
            label={o.titulo}
            wrap
            maxWidthChars={40}
            justify={Gtk.Justification.CENTER}
          />
          <label
            cssClasses={["cuenta-atras-ayuda"]}
            label={o.detalle}
            wrap
            maxWidthChars={48}
            justify={Gtk.Justification.CENTER}
          />
          <box cssClasses={["confirmacion-botones"]} spacing={10} halign={Gtk.Align.CENTER}>
            {cancelar}
            <button cssClasses={["cuenta-atras-cancelar", "confirmacion-aceptar"]} onClicked={() => cerrar(true)}>
              <label label={o.aceptar} />
            </button>
          </box>
        </box>
      </box>
    </window>
  ) as Gtk.Window

  win.connect("map", () => cancelar.grab_focus())
  return win
}

/**
 * Pregunta y resuelve `true` solo si el usuario pulsa el botón de la acción. Una petición nueva
 * con otra abierta responde `false` a la anterior: nunca se confirma nada por arrastre.
 */
export function pedirConfirmacion(o: OpcionesConfirmacion): Promise<boolean> {
  cerrar(false)
  const monitor = monitorEnfocado()
  if (!monitor) return Promise.resolve(false)
  return new Promise((resolve) => {
    responderActual = resolve
    try {
      ventana = Tarjeta(monitor, o)
      ventana.present()
    } catch (e) {
      console.error("[confirmacion] no se pudo abrir:", e)
      cerrar(false)
    }
  })
}
