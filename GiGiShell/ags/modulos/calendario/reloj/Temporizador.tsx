import { crearEspera } from "../../../utilidades/espera.ts"
import { msHastaSiguienteTick } from "../../../utilidades/intervalos.ts"
import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import {
  cancelarTemporizador,
  continuarTemporizador,
  fijarDuracionTemporizador,
  iniciarTemporizador,
  pausarTemporizador,
  restanteTemporizadorAhora,
  temporizador,
} from "./estadoReloj.ts"
import { crearCampoDuracion } from "../calendario/campos.tsx"
import { formatearRestante } from "./tiempos.ts"
import type { Visible } from "./visible.ts"

/**
 * Aquí solo se dibuja la cuenta atrás mientras se ve: quien avisa es `contadores.ts`, también con el
 * panel cerrado. La cifra es un campo editable parado y una etiqueta en marcha, porque teclear sobre
 * una cuenta en curso no la cambia (`fijarDuracion`).
 */
export function Temporizador({ visible }: { visible: Visible }): Gtk.Widget {
  const display = new Gtk.Label({ label: "00:00" })
  display.set_css_classes(["reloj-temporizador-display"])
  // La cifra (etiqueta o campo) ocupa el hueco entre el título y los botones, centrada: así queda a
  // la misma altura que la del cronómetro aunque el campo editable mida más que la etiqueta.
  display.set_vexpand(true)
  display.set_valign(Gtk.Align.CENTER)

  // El campo escribe en el estado global, y el estado global vuelve por `sincronizar`. El bucle lo
  // corta la comparación de allí (solo se reescribe si el valor difiere), no un flag aparte: así el
  // campo no se pisa a sí mismo mientras se teclea, y un cambio venido de fuera sí lo mueve.
  const campoDuracion = crearCampoDuracion(
    temporizador.get().duracionMs,
    (ms) => fijarDuracionTemporizador(ms),
    { mostrarBotones: false },
  )
  campoDuracion.widget.set_css_classes(["cal-campo-duracion", "reloj-temporizador-campo"])
  campoDuracion.widget.set_halign(Gtk.Align.CENTER)
  campoDuracion.widget.set_vexpand(true)
  campoDuracion.widget.set_valign(Gtk.Align.CENTER)

  const botonPrincipal = new Gtk.Button()
  botonPrincipal.set_css_classes(["cal-btn", "primario"])
  const etiquetaPrincipal = new Gtk.Label({ label: "Iniciar" })
  botonPrincipal.set_child(etiquetaPrincipal)

  const botonCancelar = new Gtk.Button()
  botonCancelar.set_css_classes(["cal-btn"])
  botonCancelar.set_child(new Gtk.Label({ label: "Cancelar" }))

  const tick = crearEspera()

  function pintar() {
    const restante = restanteTemporizadorAhora()
    display.set_label(formatearRestante(restante))
    if (temporizador.get().estado === "corriendo" && visible.get() && restante > 0) {
      tick.programar(msHastaSiguienteTick(restante), pintar)
    } else {
      tick.cancelar()
    }
  }

  function sincronizar() {
    const t = temporizador.get()
    const parado = t.estado === "parado"

    if (parado && campoDuracion.obtener() !== t.duracionMs) campoDuracion.establecer(t.duracionMs)
    campoDuracion.widget.set_visible(parado)
    display.set_visible(!parado)

    etiquetaPrincipal.set_label(
      t.estado === "corriendo" ? "Pausar" : t.estado === "pausado" ? "Continuar" : "Iniciar",
    )
    botonCancelar.set_sensitive(t.estado !== "parado")
    botonPrincipal.set_sensitive(t.estado !== "parado" || t.duracionMs > 0)

    pintar()
  }

  botonPrincipal.connect("clicked", () => {
    const estado = temporizador.get().estado
    if (estado === "corriendo") pausarTemporizador()
    else if (estado === "pausado") continuarTemporizador()
    else iniciarTemporizador()
  })
  botonCancelar.connect("clicked", () => cancelarTemporizador())

  const bajas = [temporizador.subscribe(sincronizar), visible.subscribe(sincronizar)]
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
        <label cssClasses={["reloj-tarjeta-icono"]} valign={Gtk.Align.CENTER} label="󰔛" />
        <label cssClasses={["reloj-tarjeta-titulo"]} valign={Gtk.Align.CENTER} label="Temporizador" halign={Gtk.Align.START} />
      </box>
      {display}
      {campoDuracion.widget}
      <box spacing={6} homogeneous>
        {botonPrincipal}
        {botonCancelar}
      </box>
    </box>
  ) as unknown as Gtk.Widget
}
