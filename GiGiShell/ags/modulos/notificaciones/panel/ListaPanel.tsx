import { Gtk } from "ags/gtk4"
import { createComputed, createState, With, onCleanup, type Accessor } from "ags"
import GLib from "gi://GLib"
import {
  groupByApp,
  notifications,
  type StoredNotification,
} from "../store"
import EmptyState from "../../../componentes/EmptyState"
import { notifDaemonConflict, type DaemonConflict } from "../daemon/comprobacion"
import BannerConflicto from "../daemon/BannerConflicto"
import ListaPlana from "./ListaPlana"
import ListaAgrupada from "./ListaAgrupada"

type VistaLista = "oculta" | "plana" | "agrupada"

const TAMANO_TRAMO = 20
const MARGEN_CRECIMIENTO_PX = 300
// Retraso del desmontaje al cerrar. Destruir decenas de tarjetas es trabajo síncrono
// en el hilo principal y, hecho justo al ocultarse la ventana, caía encima de la
// entrada de Quick Settings cuando se cambia de un panel al otro (issue #330).
const DESMONTAJE_DIFERIDO_MS = 1000

export default function ListaPanel({
  rendered,
}: {
  rendered: Accessor<boolean>
}) {
  const vacia = notifications((lista) => (lista?.length ?? 0) === 0)
  let scrollRef: Gtk.ScrolledWindow | null = null
  const obtenerVista = (): VistaLista =>
    !rendered.get() ? "oculta" : groupByApp.get() ? "agrupada" : "plana"
  const [vista, setVista] = createState<VistaLista>(obtenerVista())

  // Montaje incremental, sin reciclado: limita el coste de apertura sin destruir
  // widgets bajo el puntero durante el desplazamiento.
  const [limite, setLimite] = createState(TAMANO_TRAMO)
  // Solo se recuerda la capacidad que llenó la ventana, no los widgets ni todos
  // los tramos que el usuario haya llegado a montar al desplazarse.
  let limiteInicialPlano = TAMANO_TRAMO
  let ampliacionPendiente: number | null = null
  let comprobacionPendiente: number | null = null
  let desmontajePendiente: number | null = null

  function cancelarDesmontaje(): void {
    if (desmontajePendiente === null) return
    GLib.source_remove(desmontajePendiente)
    desmontajePendiente = null
  }
  onCleanup(cancelarDesmontaje)

  function cancelarTrabajoPendiente(): void {
    if (ampliacionPendiente !== null) {
      GLib.source_remove(ampliacionPendiente)
      ampliacionPendiente = null
    }
    if (comprobacionPendiente !== null) {
      scrollRef?.remove_tick_callback(comprobacionPendiente)
      comprobacionPendiente = null
    }
  }
  onCleanup(cancelarTrabajoPendiente)

  function comprobarTrasLayout(): void {
    if (!scrollRef || comprobacionPendiente !== null || vista.get() === "oculta") return
    // Los ticks preceden al layout. El segundo ya ve las medidas del contenido
    // nuevo, incluso si GtkAdjustment no ha emitido `changed`.
    let esperarLayout = true
    comprobacionPendiente = scrollRef.add_tick_callback(() => {
      if (esperarLayout) {
        esperarLayout = false
        return GLib.SOURCE_CONTINUE
      }
      comprobacionPendiente = null
      ampliarSiNecesario()
      return GLib.SOURCE_REMOVE
    })
  }

  /** Total montable en la vista activa: notificaciones en plana, aplicaciones en agrupada.
   *  Memoizado por identidad: `ajuste.connect("value-changed"/"changed")` dispara esto en
   *  cada tick de un scroll (hasta 60/s), y sin caché cada uno recorría la lista entera para
   *  construir un Set de apps aunque las notificaciones no hubieran cambiado desde el tick
   *  anterior. */
  let cacheListaTotal: StoredNotification[] | null = null
  let cacheAgrupadoTotal: boolean | null = null
  let cacheValorTotal = 0
  const totalMontable = (): number => {
    const lista = notifications.get() ?? []
    const agrupado = groupByApp.get()
    if (lista === cacheListaTotal && agrupado === cacheAgrupadoTotal) return cacheValorTotal
    cacheListaTotal = lista
    cacheAgrupadoTotal = agrupado
    if (!agrupado) {
      cacheValorTotal = lista.length
    } else {
      const aplicaciones = new Set<string>()
      lista.forEach((notificacion) => aplicaciones.add(notificacion.appName))
      cacheValorTotal = aplicaciones.size
    }
    return cacheValorTotal
  }

  // Amplía el tramo cerca del final o cuando el tramo actual aún no llena la ventana.
  function ampliarSiNecesario(): void {
    if (ampliacionPendiente !== null || !rendered.get() || vista.get() === "oculta") return
    const ajuste = scrollRef?.get_vadjustment()
    if (!ajuste || limite.get() >= totalMontable()) return

    const desplazable = ajuste.get_upper() > ajuste.get_page_size() + 1
    const noLlena = !desplazable
    const cercaDelFinal = desplazable
      && ajuste.get_value() + ajuste.get_page_size()
        >= ajuste.get_upper() - MARGEN_CRECIMIENTO_PX
    if (!cercaDelFinal && !noLlena) return

    // Ampliar reconstruye el <For>; se difiere para salir del layout actual de GTK.
    ampliacionPendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      const siguiente = Math.min(limite.get() + TAMANO_TRAMO, totalMontable())
      if (noLlena && vista.get() === "plana") limiteInicialPlano = siguiente
      setLimite(siguiente)
      ampliacionPendiente = null
      comprobarTrasLayout()
      return GLib.SOURCE_REMOVE
    })
  }

  function observarScroll(scroll: Gtk.ScrolledWindow): void {
    scrollRef = scroll
    const ajuste = scroll.get_vadjustment()
    if (!ajuste) return
    const alDesplazar = ajuste.connect("value-changed", ampliarSiNecesario)
    const alCambiar = ajuste.connect("changed", ampliarSiNecesario)
    onCleanup(() => {
      ajuste.disconnect(alDesplazar)
      ajuste.disconnect(alCambiar)
    })
  }

  // Las listas reinsertan widgets al cambiar su array. Restaurar el ajuste impide
  // que GTK salte al primer elemento enfocable al marcar una notificación como leída.
  function conservarPosicionScroll(actualizar: () => void): void {
    const ajuste = scrollRef?.get_vadjustment()
    const posicionAnterior = ajuste?.get_value() ?? 0
    actualizar()
    if (!ajuste) return
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      ajuste.set_value(posicionAnterior)
      return GLib.SOURCE_REMOVE
    })
  }

  // Un solo <With> combina visibilidad y agrupación para evitar fragments anidados,
  // no soportados por gnim. Al ocultar, se destruyen todos los widgets de elementos.
  const actualizarVista = () => {
    cancelarDesmontaje()
    const siguiente = obtenerVista()
    if (siguiente === vista.get()) return

    cancelarTrabajoPendiente()
    // Desmontar antes de cambiar el límite evita reajustar la lista que se retira.
    // Ambas escrituras ocurren en el mismo evento, sin pintar una vista vacía.
    setVista("oculta")
    setLimite(siguiente === "plana" ? limiteInicialPlano : TAMANO_TRAMO)
    scrollRef?.get_vadjustment()?.set_value(0)
    setVista(siguiente)
    comprobarTrasLayout()
  }
  // Al ocultarse, la lista se desmonta más tarde y con la ventana ya desmapeada (sin
  // relayout de nada visible). Si el panel vuelve a abrirse antes, se rehace igual que
  // siempre —desmontar y montar de cero— para que la reapertura no herede el estado de
  // las tarjetas (respuesta abierta, acciones, grupos plegados) ni el desplazamiento.
  const alCambiarVisibilidad = () => {
    if (!rendered.get()) {
      if (desmontajePendiente === null && vista.get() !== "oculta") {
        desmontajePendiente = GLib.timeout_add(GLib.PRIORITY_LOW, DESMONTAJE_DIFERIDO_MS, () => {
          desmontajePendiente = null
          actualizarVista()
          return GLib.SOURCE_REMOVE
        })
      }
      return
    }
    if (desmontajePendiente !== null) {
      cancelarDesmontaje()
      cancelarTrabajoPendiente()
      setVista("oculta")
    }
    actualizarVista()
  }
  onCleanup(rendered.subscribe(alCambiarVisibilidad))
  onCleanup(groupByApp.subscribe(actualizarVista))

  const conflictoVacio = createComputed(
    [vacia, notifDaemonConflict],
    (estaVacia, conflicto) => (estaVacia && conflicto) || null,
  )
  const mostrarVacio = createComputed(
    [vacia, notifDaemonConflict],
    (estaVacia, conflicto) => estaVacia && !conflicto,
  )

  return (
    <Gtk.ScrolledWindow
      cssClasses={["np-list-scroll"]}
      hscrollbarPolicy={Gtk.PolicyType.NEVER}
      vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
      // La lista ocupa el espacio restante sin imponer la altura de sus filas al panel.
      propagateNaturalHeight={false}
      vexpand
      $={observarScroll}
    >
      <box orientation={Gtk.Orientation.VERTICAL} spacing={0}>
        {/* Si otro daemon posee org.freedesktop.Notifications, mostrar el conflicto
            en vez de afirmar que no hay notificaciones. */}
        <With value={conflictoVacio}>
          {(conflicto: DaemonConflict | null) => conflicto
            ? BannerConflicto({
                conflict: conflicto,
                wrapClass: "np-empty-state",
                iconClass: "np-empty-icon",
                titleClass: "np-empty-title",
                subClass: "np-empty-sub",
                vexpand: true,
              })
            : <box visible={false} />
          }
        </With>
        <EmptyState
          icon="󰂚"
          title="Sin notificaciones"
          subtitle="Aquí aparecerán tus notificaciones"
          wrapClass="np-empty-state"
          iconClass="np-empty-icon"
          titleClass="np-empty-title"
          subClass="np-empty-sub"
          spacing={10}
          vexpand
          visible={mostrarVacio}
        />

        <With value={vista}>
          {(valor) => valor === "plana"
            ? <ListaPlana conservarScroll={conservarPosicionScroll} limite={limite} />
            : valor === "agrupada"
              ? <ListaAgrupada conservarScroll={conservarPosicionScroll} limite={limite} />
              : null}
        </With>
      </box>
    </Gtk.ScrolledWindow>
  )
}
