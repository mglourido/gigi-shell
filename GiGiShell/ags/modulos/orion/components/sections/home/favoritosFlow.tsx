// Rejilla de apps favoritas de la sección Inicio: orden editable por
// arrastre, persistido en `data/favorites.ts`. Ver `../HomeSection.tsx` para
// cómo se combina con la franja de métricas de `estadisticasSistema.tsx`.

import { onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import Gio from "gi://Gio"
import GioUnix from "gi://GioUnix?version=2.0"
import Gdk from "gi://Gdk"
import GObject from "gi://GObject"
import GLib from "gi://GLib"
import { showAppContext, hidePanel } from "../../../state"
import { favorites, setFavorites, saveFavorites, type FavoriteApp } from "../../../data/favorites"
import { checkExecExists, comandoDeFavorito, extractBin } from "../../../data/appResolver"
import { launchApp } from "../../../data/launch"
import { activarDobleClic } from "../../shared/dobleClic"
import { crearIconoApp, construirTileApp } from "../../shared/tarjetaApp"
import { vaciarFlowBox } from "../../shared/gtkUtils"
import { getAppInfos } from "../../../../../servicios/aplicaciones/catalogoInstaladas"
import { registrarInvalidadorCatalogo } from "../../../../../servicios/aplicaciones/invalidacionCatalogo"

// Cache of appId/execName → Gio.Icon for rendering favorites. Se construye
// sobre la lista ya compartida de `getAppInfos()` en vez de escanear
// `Gio.AppInfo.get_all()` por su cuenta, y se invalida junto con el resto del
// catálogo — antes no caducaba nunca en toda la sesión.
let _iconCache: Map<string, Gio.Icon | null> | null = null
function lookupGioIcon(appId: string, execName: string): Gio.Icon | null {
  if (!_iconCache) {
    _iconCache = new Map()
    for (const a of getAppInfos()) {
      const id  = a.get_id()
      const ex  = a.get_executable()
      const ico = a.get_icon()
      if (id) _iconCache.set(id, ico)
      if (ex) _iconCache.set(ex, ico)
    }
  }
  return _iconCache.get(appId) ?? _iconCache.get(execName) ?? null
}

registrarInvalidadorCatalogo(() => { _iconCache = null })

// ── Drag-to-reorder state ─────────────────────────────────────────────────────
// Uno por `HomeSection`, o sea uno por monitor: compartido a nivel de módulo, la última rejilla
// montada se quedaba con el FlowBox y los botones y en las demás el arrastre no se movía.
interface Arrastre {
  flow: Gtk.FlowBox
  botones: Map<Gtk.Widget, FavoriteApp> // button → app (for sort & drop)
  arrastrado: string | null
  orden: string[]    // current display order during drag
  previo: string[]   // order before drag started (for cancel restore)
}

const seVe = (app: FavoriteApp) => checkExecExists(comandoDeFavorito(app))

function _displayOrder(): string[] {
  return favorites.get().filter(seVe).map(a => a.id)
}

function _commitOrder(orden: string[]) {
  const favMap = new Map(favorites.get().map(f => [f.id, f]))
  const visible = orden.map(id => favMap.get(id)).filter((f): f is FavoriteApp => !!f)
  const hidden  = favorites.get().filter(f => !seVe(f))
  const next = [...visible, ...hidden]
  setFavorites(next)
  saveFavorites(next)
}

// ── Component ────────────────────────────────────────────────────────────────

function buildAppFlowBtn(app: FavoriteApp, arrastre: Arrastre): Gtk.Button {
  const btn = new Gtk.Button({ cssClasses: ["apps-tile"] })

  const gicon = lookupGioIcon(app.id, extractBin(comandoDeFavorito(app)))
  construirTileApp(btn, crearIconoApp(gicon, app.iconName, 42), app.name, false)

  // El comando se pide al pulsar, no al montar el tile: el `.desktop` puede cambiar entre medias.
  const lanzar = () => launchApp(comandoDeFavorito(app), { id: app.id, nombre: app.name, icono: app.iconName })

  // El doble clic lanza directo; se veta mientras hay un arrastre en curso
  // para que soltar un tile sobre sí mismo no lo abra de paso.
  const estaSuprimido = activarDobleClic(btn, () => {
    lanzar()
    hidePanel()
  }, () => !arrastre.arrastrado)

  btn.connect("clicked", () => {
    if (estaSuprimido()) return
    if (arrastre.arrastrado) return  // ignore clicks that are actually drag-starts
    try {
      const execRaw = comandoDeFavorito(app)
      showAppContext({
        id: app.id, name: app.name, iconName: app.iconName, gicon,
        execRaw, execName: extractBin(execRaw), appId: app.id,
        // Los favoritos guardan el id del `.desktop`, no su ruta: se resuelve
        // aquí para que el panel derecho pueda identificar el paquete. Un
        // favorito cuya app ya no existe devuelve `""` y la detección cae en el
        // binario, que es exactamente el caso en que tampoco lo encontrará —
        // por eso el panel deja el motivo escrito en vez de un botón muerto.
        desktopFile: GioUnix.DesktopAppInfo.new(app.id)?.get_filename() ?? "",
        launch: lanzar,
      })
    } catch (_) {}
  })

  // ── Drag source ───────────────────────────────────────────────────────────
  const src = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
  src.connect("prepare", () => {
    arrastre.previo = _displayOrder()
    arrastre.orden = [...arrastre.previo]
    arrastre.arrastrado = app.id
    return Gdk.ContentProvider.new_for_value(app.id)
  })
  src.connect("drag-begin", (self: any) => {
    btn.set_css_classes(["apps-tile", "app-dragging"])
    const pic = new Gtk.WidgetPaintable({ widget: btn })
    self.set_icon(pic, 20, 20)
  })
  src.connect("drag-end", () => {
    btn.set_css_classes(["apps-tile"])
    if (arrastre.arrastrado) {
      // Drag cancelled — restore original order without saving
      arrastre.orden = [...arrastre.previo]
      arrastre.flow.invalidate_sort()
      arrastre.arrastrado = null
    }
  })
  btn.add_controller(src)

  // ── Drop target (receives hover from other items' drag) ────────────────────
  const dst = new Gtk.DropTarget({ actions: Gdk.DragAction.MOVE })
  dst.set_gtypes([GObject.TYPE_STRING])
  dst.connect("motion", () => {
    const id = arrastre.arrastrado
    if (id && id !== app.id) {
      const from = arrastre.orden.indexOf(id)
      const to   = arrastre.orden.indexOf(app.id)
      if (from !== -1 && to !== -1 && from !== to) {
        const next = [...arrastre.orden]
        next.splice(from, 1)
        next.splice(to, 0, id)
        arrastre.orden = next
        arrastre.flow.invalidate_sort()
      }
    }
    return Gdk.DragAction.MOVE
  })
  dst.connect("drop", () => {
    arrastre.arrastrado = null   // cleared before drag-end fires → drag-end won't restore
    // Defer rebuild to next main-loop iteration so GTK4 can finish the DnD
    // protocol before we remove/recreate the FlowBox children.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { _commitOrder(arrastre.orden); return GLib.SOURCE_REMOVE })
    return true
  })
  btn.add_controller(dst)

  return btn
}

export function HomeSection() {
  // ── Apps FlowBox ──────────────────────────────────────────────────────────
  const appsFlow = new Gtk.FlowBox()
  const arrastre: Arrastre = { flow: appsFlow, botones: new Map(), arrastrado: null, orden: [], previo: [] }
  appsFlow.set_css_classes(["apps-grid"])
  appsFlow.selection_mode = Gtk.SelectionMode.NONE
  appsFlow.homogeneous = true
  appsFlow.column_spacing = 4
  appsFlow.row_spacing = 4
  // Pegadas a la izquierda y a su tamaño natural: con el FlowBox estirado cada celda se repartía
  // el ancho entero y las entradas (60 px) quedaban separadísimas.
  appsFlow.halign = Gtk.Align.START
  // Igual que el catálogo, limitar la fila evita que el tamaño natural de
  // FlowBox ensanche Orion más allá de su columna de 660 px (9 × 60 + 8 × 4 = 572 px).
  appsFlow.min_children_per_line = 7
  appsFlow.max_children_per_line = 9

  // Mantiene el orden editable de las aplicaciones visibles.
  appsFlow.set_sort_func((c1: any, c2: any) => {
    const b1 = c1.get_first_child() as Gtk.Widget | null
    const b2 = c2.get_first_child() as Gtk.Widget | null
    const a1 = b1 ? arrastre.botones.get(b1) : undefined
    const a2 = b2 ? arrastre.botones.get(b2) : undefined
    if (!a1 || !a2) return 0
    const i1 = arrastre.orden.indexOf(a1.id)
    const i2 = arrastre.orden.indexOf(a2.id)
    return (i1 === -1 ? 999 : i1) - (i2 === -1 ? 999 : i2)
  })

  function rebuildApps() {
    arrastre.botones.clear()
    vaciarFlowBox(appsFlow)

    // Only show apps whose exec resolves; register them for sort/drag
    for (const app of favorites.get()) {
      if (!seVe(app)) continue
      const btn = buildAppFlowBtn(app, arrastre)
      arrastre.botones.set(btn, app)
      appsFlow.append(btn)
    }

    arrastre.orden = _displayOrder()
    appsFlow.invalidate_sort()
  }

  // Carga perezosa (igual que `AppsSection`/`RiceSection`): los tiles de favoritos
  // y el `_iconCache` (`Gio.AppInfo.get_all()`) se construyen al mostrar Inicio por
  // primera vez, no al arrancar el shell —donde `NavSections` monta esta sección,
  // por monitor, aunque no se abra Orion—. Un cambio de favoritos (reordenar por
  // arrastre) solo reconstruye si la sección ya se abrió; si no, ya se cargará al
  // abrirla.
  //
  // Y ya cargada, tampoco se reconstruye con la sección FUERA DE LA VISTA (Orion
  // cerrado u otra sección): desinstalar una app quita su favorito con Orion
  // apartado, y eso rehacía los tiles en una ventana que nadie ve. Se apunta y se
  // rehace en el siguiente `map`.
  let cargado = false
  let pendiente = false
  onCleanup(favorites.subscribe(() => {
    if (!cargado) return
    if (!root.get_mapped()) { pendiente = true; return }
    rebuildApps()
  }))

  const root = (
    <box cssClasses={["section-home"]} orientation={Gtk.Orientation.VERTICAL}>

      <label label="Aplicaciones" cssClasses={["section-title"]} halign={Gtk.Align.START} />
      {appsFlow as unknown as any}

    </box>
  ) as unknown as Gtk.Widget

  root.connect("map", () => {
    if (cargado) {
      if (pendiente) { pendiente = false; rebuildApps() }
      return
    }
    cargado = true
    rebuildApps()
  })

  return root
}
