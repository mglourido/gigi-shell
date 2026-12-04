// modulos/confirmacion/PedirNombre.tsx — tarjeta flotante que pide un nombre nuevo (renombrar).
//
// Pariente de `Confirmacion.tsx`: mismo velo, misma tarjeta y mismo monitor (el enfocado), con un
// campo de texto en vez de una pregunta. La usa Orion al renombrar desde el explorador de rutas.
//
// Coste 0 en reposo: la ventana se construye al pedir y se destruye al responder. Es una layer
// OVERLAY con teclado EXCLUSIVO, así que quien la pida debe haber apartado antes cualquier otra
// OVERLAY que le dispute el teclado (Orion lo hace con `suspenderPanel` + `esperarOrionOculto`).
//
// El campo nace con el nombre actual y con `seleccion` marcada (en un fichero, la parte de antes de
// la extensión): se teclea el nombre nuevo sin tocar el tipo. Intro acepta, Esc cancela. Un nombre
// que `validar` rechaza no cierra la tarjeta: se dice por qué debajo del campo.

import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { monitorEnfocado } from "./monitor"

export interface OpcionesPedirNombre {
  /** Glifo Nerd Font. */
  icono: string
  titulo: string
  /** Nombre actual, con el que nace el campo. */
  valor: string
  /** Tramo `[inicio, fin)` del valor que nace seleccionado. */
  seleccion: [number, number]
  /** Texto del botón que acepta. */
  aceptar: string
  /** Por qué no vale el nombre, o `null` si vale. */
  validar: (nombre: string) => string | null
}

let ventana: Gtk.Window | null = null
let responderActual: ((nombre: string | null) => void) | null = null

function cerrar(nombre: string | null) {
  const responder = responderActual
  responderActual = null
  if (ventana) {
    try { ventana.destroy() } catch (_) {}
    ventana = null
  }
  responder?.(nombre)
}

function Tarjeta(monitor: Gdk.Monitor, o: OpcionesPedirNombre) {
  const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor

  const entrada = new Gtk.Entry({ text: o.valor, hexpand: true, cssClasses: ["pedir-nombre-entrada"] })
  const error = new Gtk.Label({
    cssClasses: ["pedir-nombre-error"], visible: false, wrap: true, maxWidthChars: 48,
    justify: Gtk.Justification.CENTER,
  })

  function intentarAceptar() {
    const nombre = entrada.text
    const motivo = o.validar(nombre)
    if (motivo) {
      error.label = motivo
      error.visible = true
      return
    }
    // Sin cambios no es un error: es lo mismo que cancelar.
    cerrar(nombre === o.valor ? null : nombre)
  }

  entrada.connect("activate", intentarAceptar)
  entrada.connect("changed", () => { error.visible = false })

  const win = (
    <window
      name="pedir-nombre"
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
          cerrar(null)
          return true
        }}
      />
      <box cssClasses={["cuenta-atras-fondo"]} hexpand vexpand>
        <box
          cssClasses={["cuenta-atras-tarjeta", "pedir-nombre-tarjeta"]}
          orientation={Gtk.Orientation.VERTICAL}
          halign={Gtk.Align.CENTER}
          valign={Gtk.Align.CENTER}
          hexpand
          spacing={10}
        >
          <label cssClasses={["cuenta-atras-icono", "pedir-nombre-icono"]} label={o.icono} />
          <label
            cssClasses={["cuenta-atras-titulo"]}
            label={o.titulo}
            wrap
            maxWidthChars={40}
            justify={Gtk.Justification.CENTER}
          />
          {entrada}
          {error}
          <box cssClasses={["confirmacion-botones"]} spacing={10} halign={Gtk.Align.CENTER}>
            <button cssClasses={["cuenta-atras-cancelar"]} onClicked={() => cerrar(null)}>
              <label label="Cancelar" />
            </button>
            <button cssClasses={["cuenta-atras-cancelar"]} onClicked={intentarAceptar}>
              <label label={o.aceptar} />
            </button>
          </box>
        </box>
      </box>
    </window>
  ) as Gtk.Window

  // La selección se pone DESPUÉS del foco: `grab_focus` de un `Gtk.Entry` selecciona todo el texto,
  // y hacerlo en el mismo `map` lo pisaría. Un idle basta para que el foco ya esté puesto.
  win.connect("map", () => {
    entrada.grab_focus()
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (ventana === win) entrada.select_region(o.seleccion[0], o.seleccion[1])
      return GLib.SOURCE_REMOVE
    })
  })
  return win
}

/**
 * Pide un nombre y resuelve con él, o `null` si se cancela o no cambia. Una petición nueva con otra
 * abierta cancela la anterior.
 */
export function pedirNombre(o: OpcionesPedirNombre): Promise<string | null> {
  cerrar(null)
  const monitor = monitorEnfocado()
  if (!monitor) return Promise.resolve(null)
  return new Promise((resolve) => {
    responderActual = resolve
    try {
      ventana = Tarjeta(monitor, o)
      ventana.present()
    } catch (e) {
      console.error("[pedir-nombre] no se pudo abrir:", e)
      cerrar(null)
    }
  })
}
