// Tarjeta por monitor de la cuenta atrás que gestiona controlador.ts.
import { createComputed, onCleanup } from "ags"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import app from "ags/gtk4/app"
import { cuenta, pedirCancelacion, registrarCadencia, restanteUs } from "./controlador"
import { anchoFisico, hzDeWidget, intervaloPorPixel } from "../../utilidades/fpsRecorrido"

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
              onCleanup(registrarCadencia((duracionS) => {
                const ancho = anchoFisico(self)
                return ancho > 0 ? intervaloPorPixel(ancho / duracionS, hzDeWidget(self)) : 0
              }))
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
