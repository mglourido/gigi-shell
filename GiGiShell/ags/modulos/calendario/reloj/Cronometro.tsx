import { tiempoTranscurridoMs } from "../../../servicios/sistema/tiempoTranscurrido.ts"
import { crearEspera } from "../../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../../utilidades/intervalos.ts"
import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import { cronometro, iniciarCronometro, pausarCronometro, reiniciarCronometro } from "./estadoReloj.ts"
import { formatearCronometro, transcurrido } from "./tiempos.ts"
import type { Visible } from "./visible.ts"

export function Cronometro({ visible }: { visible: Visible }): Gtk.Widget {
  const etiqueta = new Gtk.Label({ label: formatearCronometro(0) })
  etiqueta.set_css_classes(["reloj-crono-display"])
  // Mismo reparto que el temporizador: la cifra centrada en el hueco y los botones abajo, para que
  // las dos tarjetas, que se estiran a la misma altura, alineen cifras y botones.
  etiqueta.set_vexpand(true)
  etiqueta.set_valign(Gtk.Align.CENTER)

  const botonPrincipal = new Gtk.Button()
  botonPrincipal.set_css_classes(["cal-btn", "primario"])
  const etiquetaPrincipal = new Gtk.Label({ label: "Iniciar" })
  botonPrincipal.set_child(etiquetaPrincipal)

  const botonReiniciar = new Gtk.Button()
  botonReiniciar.set_css_classes(["cal-btn"])
  botonReiniciar.set_child(new Gtk.Label({ label: "Reiniciar" }))

  const tick = crearEspera()

  function pintar() {
    const actual = cronometro.get()
    const medida = transcurrido(actual, tiempoTranscurridoMs())
    etiqueta.set_label(formatearCronometro(medida))
    if (actual.estado === "corriendo" && visible.get()) {
      tick.programar(msHastaSiguienteTickAscendente(medida), pintar)
    } else {
      tick.cancelar()
    }
  }

  function sincronizar() {
    const estado = cronometro.get().estado
    etiquetaPrincipal.set_label(
      estado === "corriendo" ? "Pausar" : estado === "pausado" ? "Continuar" : "Iniciar",
    )
    // Como «Cancelar» del temporizador: sin nada que reiniciar, el botón se ve apagado.
    botonReiniciar.set_sensitive(estado !== "parado")
    pintar()
  }

  botonPrincipal.connect("clicked", () => {
    if (cronometro.get().estado === "corriendo") pausarCronometro()
    else iniciarCronometro()
  })
  botonReiniciar.connect("clicked", () => reiniciarCronometro())

  const bajas = [cronometro.subscribe(sincronizar), visible.subscribe(sincronizar)]
  onCleanup(() => {
    tick.cancelar()
    for (const baja of bajas) if (typeof baja === "function") baja()
  })
  sincronizar()

  return (
    <box
      cssClasses={["reloj-tarjeta", "reloj-herramienta"]}
      orientation={Gtk.Orientation.VERTICAL}
      spacing={7}
      hexpand
      // Explícito: el `vexpand` de la cifra sube por los padres y, sin esto, la tarjeta se expande y
      // reparte el panel a medias con la lista de alarmas.
      vexpand={false}
    >
      <box spacing={4} valign={Gtk.Align.CENTER}>
        <label cssClasses={["reloj-tarjeta-icono"]} valign={Gtk.Align.CENTER} label="󰔟" />
        <label cssClasses={["reloj-tarjeta-titulo"]} valign={Gtk.Align.CENTER} label="Cronómetro" halign={Gtk.Align.START} />
      </box>
      {etiqueta}
      <box spacing={6} homogeneous>
        {botonPrincipal}
        {botonReiniciar}
      </box>
    </box>
  ) as unknown as Gtk.Widget
}
