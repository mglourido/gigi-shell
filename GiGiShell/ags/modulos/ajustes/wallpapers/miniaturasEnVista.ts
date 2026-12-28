// modulos/ajustes/wallpapers/miniaturasEnVista.ts — las imágenes de la lista de fondos, solo las
// que están a la vista o a una página de distancia.
//
// `Gtk.ScrolledWindow` no virtualiza, y `Gtk.ListView` tampoco serviría: mantiene unas 200 filas
// construidas alrededor de la vista, más de las que hay. Las filas se quedan (así no cambian ni el
// alto, ni el scroll, ni el foco) y lo que se suelta es la textura, que es lo que pesa.

import { onCleanup } from "ags"
import type { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { marcoMiniatura, type MarcoMiniatura } from "../../orion/components/sections/rice/comunes"
import { loadThumbnails } from "../../orion/services/wallpaperThumbs"
import { rangoEnVista } from "./rangoEnVista.ts"

/** Se llama al construir la sección: su limpieza cuelga de ese ámbito. `rutas` da el orden de las filas. */
export function crearMiniaturasEnVista(rutas: () => string[], ancho: number, alto: number, clase: string) {
  const marcos = new Map<string, MarcoMiniatura>()
  const cargadas = new Set<string>()
  let ajuste: Gtk.Adjustment | null = null
  let senales: number[] = []
  let pendiente = 0

  const actualizar = () => {
    if (!ajuste) return
    const lista = rutas()
    const [desde, hasta] = rangoEnVista(ajuste.get_value(), ajuste.get_page_size(), ajuste.get_upper(), lista.length)
    const cerca = new Set(lista.slice(desde, hasta))
    for (const ruta of cargadas) {
      if (cerca.has(ruta)) continue
      cargadas.delete(ruta)
      marcos.get(ruta)?.quitar()
    }
    const nuevas = [...cerca].filter((ruta) => marcos.has(ruta) && !cargadas.has(ruta))
    if (!nuevas.length) return
    for (const ruta of nuevas) cargadas.add(ruta)
    // Una imagen puede llegar tarde (hay que generarla): si ya no toca, no se pone.
    loadThumbnails(nuevas, (ruta, textura) => {
      if (cargadas.has(ruta)) marcos.get(ruta)?.poner(textura)
    }, { podar: false })
  }

  /** Agrupa los avisos de un mismo fotograma, y espera a que `<For>` haya puesto las filas nuevas. */
  const pedir = () => {
    if (pendiente) return
    pendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      pendiente = 0
      actualizar()
      return GLib.SOURCE_REMOVE
    })
  }

  onCleanup(() => {
    if (pendiente) GLib.source_remove(pendiente)
    pendiente = 0
    for (const id of senales) ajuste?.disconnect(id)
    senales = []
    ajuste = null
    // Sin esperar a que el recolector se lleve las filas.
    for (const ruta of cargadas) marcos.get(ruta)?.quitar()
    cargadas.clear()
    marcos.clear()
  })

  return {
    /** El hueco de una fila, vacío hasta que se acerque a la vista. Se llama al construir la fila. */
    miniatura(ruta: string): Gtk.Overlay {
      const marco = marcoMiniatura(ancho, alto, clase)
      marcos.set(ruta, marco)
      onCleanup(() => {
        if (marcos.get(ruta) !== marco) return
        marcos.delete(ruta)
        cargadas.delete(ruta)
      })
      pedir()
      return marco.caja
    },
    seguir(scroll: Gtk.ScrolledWindow) {
      ajuste = scroll.get_vadjustment()
      // `changed`: el alto o el número de filas; también el primer reparto de tamaño.
      senales = [ajuste.connect("value-changed", pedir), ajuste.connect("changed", pedir)]
      pedir()
    },
  }
}
