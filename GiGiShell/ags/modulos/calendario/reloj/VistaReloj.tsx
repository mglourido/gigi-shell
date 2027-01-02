import GLib from "gi://GLib"
import { crearEspera } from "../../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../../utilidades/intervalos.ts"
import { Gtk } from "ags/gtk4"
import { createState, onCleanup } from "ags"
import { formatearFechaLarga } from "../dominio/fechas.ts"
import { hoyReactivo } from "../estado.ts"
import { Cronometro } from "./Cronometro.tsx"
import { FormularioAlarma } from "./FormularioAlarma.tsx"
import { crearFormularioEnOverlay } from "../formularioEnOverlay.ts"
import { ListaAlarmas } from "./ListaAlarmas.tsx"
import { Temporizador } from "./Temporizador.tsx"
import type { Alarma } from "./tipos.ts"
import type { Visible } from "./visible.ts"

/** La fecha larga va por `hoyReactivo` y no por el tick de la hora: cambia una vez al día. */
export function VistaReloj({ visible }: { visible: Visible }): Gtk.Widget {
  const [editandoAlarma, establecerEditandoAlarma] = createState<{ alarma: Alarma | null } | null>(null)

  const horaGrande = new Gtk.Label({ label: "" })
  horaGrande.set_css_classes(["reloj-hora-grande"])

  const fechaHoy = new Gtk.Label({ label: "" })
  fechaHoy.set_css_classes(["reloj-fecha"])

  const tick = crearEspera()

  function pintarHora() {
    const ahora = GLib.DateTime.new_now_local()
    horaGrande.set_label(ahora.format("%H:%M:%S") ?? "")
    if (visible.get()) tick.programar(msHastaSiguienteTickAscendente(Date.now(), 1000), pintarHora)
    else tick.cancelar()
  }

  const pintarFecha = () => fechaHoy.set_label(formatearFechaLarga(hoyReactivo.get()))

  const bajas = [visible.subscribe(pintarHora), hoyReactivo.subscribe(pintarFecha)]
  onCleanup(() => {
    tick.cancelar()
    for (const baja of bajas) if (typeof baja === "function") baja()
  })
  pintarFecha()
  pintarHora()

  const listaAlarmas = ListaAlarmas({
    visible,
    alEditar: (alarma) => establecerEditandoAlarma({ alarma }),
  })

  const contenido = (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={8} cssClasses={["reloj-vista"]}>
      <box spacing={10} cssClasses={["reloj-cabecera"]}>
        {horaGrande}
        <box hexpand />
        <box valign={Gtk.Align.CENTER}>{fechaHoy}</box>
      </box>

      <box homogeneous spacing={8} cssClasses={["reloj-herramientas"]}>
        {Temporizador({ visible })}
        {Cronometro({ visible })}
      </box>

      <box
        cssClasses={["reloj-tarjeta", "reloj-tarjeta-alarmas"]}
        orientation={Gtk.Orientation.VERTICAL}
        vexpand
      >
        <box cssClasses={["reloj-alarmas-cabecera"]} spacing={4}>
          <label cssClasses={["reloj-tarjeta-icono"]} label="󰀠" valign={Gtk.Align.CENTER} />
          <label cssClasses={["reloj-tarjeta-titulo"]} label="Alarmas" hexpand halign={Gtk.Align.START} valign={Gtk.Align.CENTER} />
          <button
            cssClasses={["cal-btn", "primario", "reloj-nueva-alarma"]}
            valign={Gtk.Align.CENTER}
            onClicked={() => establecerEditandoAlarma({ alarma: null })}
          >
            <box spacing={8} valign={Gtk.Align.CENTER}>
              <label cssClasses={["reloj-nueva-alarma-icono"]} label="󰐕" />
              <label label="Nueva" />
            </box>
          </button>
        </box>
        <Gtk.ScrolledWindow
          vexpand
          hscrollbarPolicy={Gtk.PolicyType.NEVER}
          cssClasses={["reloj-alarmas-scroll"]}
        >
          {listaAlarmas}
        </Gtk.ScrolledWindow>
      </box>
    </box>
  ) as unknown as Gtk.Widget

  // El formulario se monta y desmonta con un overlay propio en vez de vivir siempre oculto: así sus
  // widgets no existen mientras no se edita nada, igual que en el editor de eventos.
  const overlay = new Gtk.Overlay()
  overlay.set_child(contenido)

  const formulario = crearFormularioEnOverlay(overlay)
  function sincronizarFormulario(reintento = false) {
    const estado = editandoAlarma.get()
    try {
      if (estado) {
        if (!reintento || !formulario.montado()) formulario.montar(() => FormularioAlarma({
          alarma: estado.alarma,
          alCerrar: () => establecerEditandoAlarma(null),
        }))
      } else {
        formulario.desmontar()
      }
    } catch (error) {
      console.error("[reloj] no se pudo abrir o cerrar el formulario de alarma:", error)
    }
  }
  // Igual que el editor de eventos: `subscribe` solo avisa de los cambios, así que el estado
  // inicial hay que aplicarlo a mano.
  const bajaFormulario = editandoAlarma.subscribe(() => sincronizarFormulario())
  const bajaReintento = visible.subscribe(() => {
    if (visible.get() && editandoAlarma.get() && !formulario.montado()) sincronizarFormulario(true)
  })
  sincronizarFormulario()
  onCleanup(() => {
    if (typeof bajaFormulario === "function") bajaFormulario()
    if (typeof bajaReintento === "function") bajaReintento()
    formulario.desmontar()
  })

  return overlay as unknown as Gtk.Widget
}
