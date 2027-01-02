import { Gtk } from "ags/gtk4"
import { createState, onCleanup } from "ags"
import Interruptor from "../../../componentes/Interruptor.tsx"
import { ticReloj } from "../../../servicios/sistema/reloj.ts"
import { crearReconstruccionCoalescida } from "../../../utilidades/coalescer.ts"
import { alarmas, alternarAlarma, eliminarAlarma } from "./estadoReloj.ts"
import { textoProximaActivacion, textoRepeticion } from "./planificadorAlarmas.ts"
import type { Alarma } from "./tipos.ts"
import type { Visible } from "./visible.ts"

/**
 * Agrupa las alarmas por estado y actualiza su vencimiento visible. El «En 3 h 12 min» va con el tic
 * del minuto y al mostrarse la sección, sin un temporizador por fila.
 */
export function ListaAlarmas(
  { visible, alEditar }: { visible: Visible; alEditar: (alarma: Alarma) => void },
): Gtk.Widget {
  const lista = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
  lista.set_css_classes(["reloj-lista-alarmas"])
  const repintarProximas: ((ahora: number) => void)[] = []

  function fila(alarma: Alarma): Gtk.Widget {
    const proxima = new Gtk.Label({ halign: Gtk.Align.START })
    proxima.set_css_classes(["reloj-alarma-proxima"])
    repintarProximas.push((ahora) => {
      const texto = textoProximaActivacion(alarma, ahora)
      proxima.set_label(texto ?? "")
      proxima.set_visible(texto !== null)
    })
    const [activa] = createState(alarma.activa)

    return (
      <box cssClasses={alarma.activa ? ["reloj-alarma", "activa"] : ["reloj-alarma"]} spacing={10}>
        <box orientation={Gtk.Orientation.VERTICAL} hexpand spacing={4}>
          <box spacing={8}>
            <label cssClasses={["reloj-alarma-hora"]} label={alarma.hora} halign={Gtk.Align.START} />
            <label
              cssClasses={["reloj-alarma-etiqueta"]}
              label={alarma.etiqueta.trim() === "" ? "Alarma" : alarma.etiqueta}
              halign={Gtk.Align.START}
              valign={Gtk.Align.CENTER}
              xalign={0}
              hexpand
              ellipsize={3}
            />
          </box>
          <box spacing={6}>
            <label cssClasses={["reloj-alarma-chip"]} label={textoRepeticion(alarma)} halign={Gtk.Align.START} />
            {proxima}
          </box>
        </box>
        <box spacing={4} valign={Gtk.Align.CENTER}>
          <button cssClasses={["cal-icon-btn", "small"]} tooltipText="Editar" onClicked={() => alEditar(alarma)}>
            <label label="󰏫" />
          </button>
          <button cssClasses={["cal-icon-btn", "small", "peligro"]} tooltipText="Eliminar" onClicked={() => eliminarAlarma(alarma.id)}>
            <label label="󰆴" />
          </button>
        </box>
        <Interruptor activo={activa} alAlternar={() => alternarAlarma(alarma.id)} />
      </box>
    ) as unknown as Gtk.Widget
  }

  function reconstruir() {
    repintarProximas.length = 0
    let hijo = lista.get_first_child()
    while (hijo) {
      const siguiente = hijo.get_next_sibling()
      lista.remove(hijo)
      hijo = siguiente
    }

    const todas = alarmas.get()
    if (todas.length === 0) {
      lista.append(
        (
          <box cssClasses={["cal-agenda-empty"]} orientation={Gtk.Orientation.VERTICAL} spacing={4}>
            <label cssClasses={["cal-empty-icon"]} label="󰀠" />
            <label cssClasses={["cal-empty-sub"]} label="No hay alarmas" />
          </box>
        ) as unknown as Gtk.Widget,
      )
      return
    }

    const activas = todas.filter((a) => a.activa).sort((a, b) => a.hora.localeCompare(b.hora))
    const inactivas = todas.filter((a) => !a.activa).sort((a, b) => a.hora.localeCompare(b.hora))

    for (const alarma of activas) lista.append(fila(alarma))
    if (inactivas.length > 0) {
      lista.append(
        (
          <label cssClasses={["reloj-separador"]} label="Desactivadas" halign={Gtk.Align.START} />
        ) as unknown as Gtk.Widget,
      )
      for (const alarma of inactivas) lista.append(fila(alarma))
    }
    actualizarProximas()
  }

  function actualizarProximas() {
    const ahora = Date.now()
    for (const repintar of repintarProximas) repintar(ahora)
  }

  const repintado = crearReconstruccionCoalescida(reconstruir)
  const bajas = [
    alarmas.subscribe(repintado.programar),
    ticReloj.subscribe(() => { if (visible.get()) actualizarProximas() }),
    // Al ocultarse no se reconstruye: sería levantar filas para nadie. `programar` colapsa además
    // el caso de abrir la sección justo cuando cambia la lista.
    visible.subscribe(() => { if (visible.get()) repintado.programar() }),
  ]
  onCleanup(() => {
    repintado.cancelar()
    repintarProximas.length = 0
    for (const baja of bajas) if (typeof baja === "function") baja()
  })
  repintado.ahora()

  return lista as unknown as Gtk.Widget
}
