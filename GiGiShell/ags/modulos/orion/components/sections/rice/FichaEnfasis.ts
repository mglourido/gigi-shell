// modulos/orion/components/sections/rice/FichaEnfasis.ts
//
// Apartado «Énfasis» de la ficha de un fondo (suelto o de un grupo): quitarle la
// enfatización y elegir sus propios colores de acento. Se guarda en la entrada del
// fondo en `wallpapers.json` (`sinEnfasis`, `acentos`) y lo aplica
// `servicios/fondos/acento.ts`, que decide en este orden (`decidirAcento`):
// «Enfatizar» apagado → vídeo con «Enfatizar fondos de vídeo» apagado → «Quitar
// enfatización» → colores propios encima de los fijados en Ajustes → calculados.
//
// Los colores salen RELLENOS con los que se ven: los propios, o si no los fijados
// en Ajustes, o si no los calculados del fondo (`paletaCalculada`, que comparte
// caché con el acento: con el fondo puesto no lanza nada). Así el usuario parte del
// color real y no de uno cualquiera.
//
// ⚠️ Nada de aquí reconstruye el apartado al editar. El `notify::rgba` llega desde
// el propio `Gtk.ColorDialogButton`, y destruirlo dentro de su manejador es el
// patrón del SIGSEGV de `servicios/pantalla/`. Se actualiza en su sitio: marcas,
// visibilidad de «Volver a los calculados» y el color de cada botón.

import { Gtk } from "ags/gtk4"
import Gdk from "gi://Gdk"
import { createState } from "ags"
import Interruptor from "../../../../../componentes/Interruptor"
import { TextoInformativo, TituloAjuste } from "../../../../ajustes/componentes"
import { acentoAdaptativoEnabled, acentoVideos } from "../../../../ajustes/preferences"
import { paletaCalculada } from "../../../../../servicios/fondos/acento"
import { coloresVisibles, fijadosDeFondo } from "../../../../../servicios/fondos/acentoAjustes"
import { ajustesAcento } from "../../../../../servicios/fondos/acentoPreferencias"
import { ACENTOS, hexDeRgba } from "../../../../../servicios/fondos/acentoCss"
import { esVideo } from "../../../../../servicios/fondos/formatosFondo"
import {
  wallpapersConfig, setSinEnfasis, setAcentoFondo, quitarAcentosFondo,
} from "../../../data/wallpaperConfig"
import textosPersonalizacion from "../../../../../textos/ajustes/personalizacion.json" with { type: "json" }
import { boton, columna, etiqueta, fila } from "./comunes"

const tColores = textosPersonalizacion.apariencia.acento.avanzado.colores

/** Fila de título + explicación + control, como las de Ajustes y la de «aleatorio». */
function filaAjuste(titulo: string, ayuda: string, control: Gtk.Widget): Gtk.Box {
  const caja = fila(8, ["rice-toggle-row"])
  const textos = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, halign: Gtk.Align.START })
  textos.append(TituloAjuste({ label: titulo }))
  textos.append(TextoInformativo({ label: ayuda, wrap: true, maxWidthChars: 54, xalign: 0 }))
  caja.append(textos)
  control.set_valign(Gtk.Align.CENTER)
  caja.append(control)
  return caja
}

export function FichaEnfasis(path: string): Gtk.Widget {
  const raiz = columna(6)
  const entrada = () => wallpapersConfig.get().fondos[path]

  raiz.append(etiqueta("Énfasis", ["rice-subtitle", "rice-seccion"]))

  // Por qué ahora mismo no se ve lo que se elige aquí, si es el caso.
  const avisos: string[] = []
  if (!acentoAdaptativoEnabled.get()) {
    avisos.push("«Enfatizar fondo de escritorio» está apagado (Ajustes > Personalización): " +
      "lo de aquí se guarda y se aplicará al encenderlo.")
  } else if (esVideo(path) && !acentoVideos.get()) {
    avisos.push("«Enfatizar fondos de vídeo» está apagado: este vídeo usa los colores de fábrica.")
  }
  for (const a of avisos) raiz.append(etiqueta(a, ["rice-help", "dim"]))

  // ── Quitar enfatización ─────────────────────────────────────────────────────
  const [sinEnfasis, setSinEnfasisLocal] = createState(entrada()?.sinEnfasis === true)
  raiz.append(filaAjuste(
    "Quitar enfatización",
    "Con este fondo, el Shell usa sus colores de fábrica en vez de los del fondo.",
    Interruptor({
      activo: sinEnfasis,
      alAlternar: () => {
        const on = !sinEnfasis.get()
        setSinEnfasis(path, on)
        setSinEnfasisLocal(on)
        colores.set_sensitive(!on)
      },
    }) as Gtk.Widget,
  ))

  // ── Colores ─────────────────────────────────────────────────────────────────
  const colores = columna(6)
  colores.set_sensitive(!sinEnfasis.get())
  colores.append(etiqueta(
    "Salen del fondo. Cambia el que quieras: se guarda solo para este fondo y manda " +
    "sobre los fijados en Ajustes.", ["rice-help"]))

  let calculada: string[] | null = null
  let listo = false
  const botones: Gtk.ColorDialogButton[] = []
  const marcas: Gtk.Label[] = []
  // Poner `rgba` desde aquí emite `notify::rgba`: sin esta guarda, rellenar con los
  // calculados los guardaría como propios.
  let reflejando = false

  const volver = boton("Volver a los calculados", ["rice-btn"], () => {
    quitarAcentosFondo(path)
    reflejar()
  })
  volver.set_halign(Gtk.Align.START)

  const reflejar = () => {
    const propios = entrada()?.acentos ?? []
    const visibles = coloresVisibles(calculada, fijadosDeFondo(entrada(), ajustesAcento.get().manuales))
    reflejando = true
    botones.forEach((b, i) => {
      const rgba = new Gdk.RGBA()
      if (hexDeRgba(b.rgba) !== visibles[i] && rgba.parse(visibles[i])) b.rgba = rgba
      b.set_sensitive(listo)
      marcas[i].set_visible(propios[i] != null)
    })
    reflejando = false
    volver.set_visible(propios.some(c => c != null))
  }

  for (let i = 0; i < ACENTOS; i++) {
    const b = new Gtk.ColorDialogButton({
      dialog: new Gtk.ColorDialog({ withAlpha: false, title: tColores.elegir }),
    })
    b.connect("notify::rgba", () => {
      if (reflejando || !listo) return
      setAcentoFondo(path, i, hexDeRgba(b.rgba))
      marcas[i].set_visible(true)
      volver.set_visible(true)
    })
    botones.push(b)
    const marca = etiqueta("propio", ["rice-estado", "ok"])
    marca.set_valign(Gtk.Align.CENTER)
    marcas.push(marca)

    const control = fila(8)
    control.append(marca)
    control.append(b)
    colores.append(filaAjuste(tColores.nombres[i], tColores.papeles[i], control))
  }
  colores.append(volver)
  raiz.append(colores)

  reflejar()
  // Con la paleta en caché (el fondo puesto, o uno ya visto) llega en el acto; si
  // no, es una extracción en otro proceso y los botones esperan desactivados.
  void paletaCalculada(path).then((p) => {
    calculada = p
    listo = true
    if (raiz.get_root() !== null) reflejar()
  })

  return raiz
}
