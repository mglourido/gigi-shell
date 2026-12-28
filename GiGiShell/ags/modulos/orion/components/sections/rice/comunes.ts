// modulos/orion/components/sections/rice/comunes.ts
//
// Piezas compartidas por las cuatro vistas de la sección "Temas": la rejilla, el
// editor de franjas, el de un grupo y el de un fondo suelto.
//
// Todo esto es GTK imperativo, como el resto de la sección. NO se usa `<For>` en
// ninguna de estas vistas y no es un olvido: son listas que se reconstruyen
// enteras al editarlas, y `<For>` indexa por identidad de objeto — el patrón que
// ya provocó destrucción de widgets en pleno evento de foco y el SIGSEGV de las
// franjas horarias de Ajustes > Pantalla. Reconstruir una lista de cinco filas
// es gratis; perder el shell no.

import { type Gdk, Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import Pango from "gi://Pango"
import { loadThumbnails } from "../../../services/wallpaperThumbs"
import { normalizarHora } from "../../../data/wallpaperSchedule"

export interface MarcoMiniatura {
  caja: Gtk.Overlay
  poner(textura: Gdk.Texture): void
  /** Suelta la imagen y vuelve a enseñar el hueco, del mismo tamaño. */
  quitar(): void
}

/** El hueco de tamaño fijo donde va una miniatura, sin cargar nada. */
export function marcoMiniatura(ancho: number, alto: number, clase = "rice-chip-img"): MarcoMiniatura {
  // `Gtk.Overlay` y no `Gtk.Box`: un `Gtk.Picture` hijo directo aporta su tamaño natural (el de la
  // textura), y las imágenes con otra proporción salían más anchas que las demás. El overlay solo
  // mide su hijo principal (el hueco, de tamaño fijo); la imagen va encima y se recorta a ese tamaño.
  const caja = new Gtk.Overlay({ cssClasses: ["rice-thumb-viewport"] })
  caja.set_overflow(Gtk.Overflow.HIDDEN)
  caja.set_size_request(ancho, alto)

  const hueco = new Gtk.Box({ cssClasses: ["rice-thumb-placeholder"] })
  hueco.set_size_request(ancho, alto)
  caja.set_child(hueco)

  let imagen: Gtk.Picture | null = null
  const quitar = () => {
    if (!imagen) return
    caja.remove_overlay(imagen)
    imagen = null
    hueco.set_visible(true)
  }
  const poner = (textura: Gdk.Texture) => {
    if (caja.get_child() !== hueco) return
    quitar()
    imagen = new Gtk.Picture({ cssClasses: [clase] })
    imagen.set_paintable(textura)
    imagen.content_fit = Gtk.ContentFit.COVER
    caja.add_overlay(imagen)
    hueco.set_visible(false)
  }
  return { caja, poner, quitar }
}

/**
 * Miniatura de UNA imagen.
 *
 * `podar: false` es obligatorio: sin él, pedir una sola miniatura borraría de la
 * caché las de todos los demás fondos (ver el aviso en `wallpaperThumbs.ts`).
 */
export function miniatura(path: string, ancho: number, alto: number, clase = "rice-chip-img"): Gtk.Overlay {
  const marco = marcoMiniatura(ancho, alto, clase)
  loadThumbnails([path], (_p, tex) => marco.poner(tex), { podar: false })
  return marco.caja
}

export function etiqueta(texto: string, clases: string[], xalign = 0): Gtk.Label {
  const l = new Gtk.Label({ label: texto, cssClasses: clases })
  l.set_xalign(xalign)
  // Las explicaciones suelen ocupar varias frases. Sin wrap, su ancho mínimo es
  // el de la línea completa y GTK ensancha Orion antes de que el viewport pueda
  // recortarla. Al envolver, el mínimo pasa a ser el de una palabra y el texto
  // se adapta al ancho estable del panel.
  if (clases.includes("rice-help")) l.set_wrap(true)
  return l
}

export function boton(texto: string, clases: string[], alPulsar: () => void): Gtk.Button {
  const b = new Gtk.Button({ label: texto, cssClasses: clases })
  b.connect("clicked", alPulsar)
  return b
}

/** Fila horizontal con separación; el atajo que más se repite aquí. */
export function fila(spacing = 6, clases: string[] = []): Gtk.Box {
  return new Gtk.Box({ spacing, cssClasses: clases })
}

export function columna(spacing = 6, clases: string[] = []): Gtk.Box {
  return new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing, cssClasses: clases })
}

/**
 * Campo de hora "HH:MM".
 *
 * Confirma al salir del campo y con Enter — así se puede teclear la hora entera
 * antes de que nadie la interprete — y acepta `7`, `730` o `7.30` (se guarda
 * normalizado). Una hora inválida, o que `alConfirmar` rechace devolviendo `false`
 * (p. ej. porque otro tramo ya la usa), NO se propaga: el campo revierte a la
 * última hora buena y, si el usuario sigue en él (Enter), se marca con `.invalida`
 * hasta el siguiente cambio, porque
 * guardar basura dejaría la franja sin efecto sin ninguna señal visible.
 *
 * "Última hora buena" se actualiza al confirmar: comparar siempre contra el
 * `valor` con que nació el campo hacía que volver a teclear la hora original tras
 * un cambio no hiciera nada.
 */
export function campoHora(valor: string, alConfirmar: (nueva: string) => boolean | void): Gtk.Entry {
  const entry = new Gtk.Entry({
    text: valor,
    cssClasses: ["rice-hora"],
    maxLength: 5,
    widthChars: 5,
    xalign: 0.5,
  })
  let aceptada = valor

  const confirmar = (avisar: boolean) => {
    const hora = normalizarHora(entry.get_text())
    let valida = hora !== null
    if (hora !== null && hora !== aceptada) {
      if (alConfirmar(hora) === false) valida = false
      else aceptada = hora
    }
    // Primero el texto y después la marca: `set_text` dispara `changed`, que la quita.
    entry.set_text(aceptada)
    if (!valida && avisar) entry.add_css_class("invalida")
  }

  entry.connect("changed", () => entry.remove_css_class("invalida"))
  entry.connect("activate", () => confirmar(true))
  const foco = new Gtk.EventControllerFocus()
  foco.connect("leave", () => confirmar(false))   // al salir se revierte sin más: el campo ya no está a la vista del usuario
  entry.add_controller(foco)
  return entry
}

/** Chip pulsable de dos estados (aptitud de un fondo, selección de una franja). */
export function chip(texto: string, activo: boolean, alPulsar: () => void): Gtk.Button {
  const b = new Gtk.Button({
    label: texto,
    cssClasses: activo ? ["rice-chip", "on"] : ["rice-chip"],
  })
  b.connect("clicked", alPulsar)
  return b
}

export function nombreDe(path: string): string {
  return GLib.path_get_basename(path).replace(/\.[^.]+$/, "")
}

export function carpetaDe(path: string): string {
  return GLib.path_get_basename(GLib.path_get_dirname(path))
}

/** Cabecera de una subvista, con su vuelta atrás. */
export function cabeceraVuelta(titulo: string, alVolver: () => void): Gtk.Box {
  const caja = fila(8, ["rice-subheader"])
  const atras = new Gtk.Button({ cssClasses: ["rice-back-btn"] })
  atras.set_child(new Gtk.Image({ iconName: "go-previous-symbolic" }))
  atras.connect("clicked", alVolver)
  caja.append(atras)
  const t = etiqueta(titulo, ["rice-subtitle"])
  t.set_hexpand(true)
  t.set_ellipsize(Pango.EllipsizeMode.END)
  t.set_tooltip_text(titulo)
  caja.append(t)
  return caja
}
