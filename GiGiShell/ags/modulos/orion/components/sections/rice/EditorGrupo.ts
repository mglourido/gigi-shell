// modulos/orion/components/sections/rice/EditorGrupo.ts
//
// Editor de un GRUPO: su nombre y su línea de 24 h.
//
// Un grupo es UNA entidad de cara al sorteo (para el sistema es un fondo, no N),
// y su línea de tiempo es SUYA, independiente de las franjas globales — así un
// grupo puede mudar a las 5:00 aunque "día" empiece a las 7:00. Cada tramo lleva
// una LISTA de imágenes: si hay varias, el motor sortea entre ellas. Un tramo
// VACÍO es la forma de decir "a estas horas este grupo no sale", y entonces el
// grupo queda fuera de la selección hasta el tramo siguiente.
//
// ⚠️ Igual que en `EditorFranjas`: editar una hora o el nombre NO reconstruye la
// lista. Los campos confirman al perder el foco (o con Enter), y reconstruir ahí
// destruiría el `Gtk.Entry` enfocado desde su propio manejador — el SIGSEGV
// documentado en `servicios/pantalla/`; tampoco con Enter hay ruta segura.
// Reconstruyen solo los botones.
//
// Por eso las tarjetas de tramo son PERSISTENTES entre reconstrucciones: al
// confirmar una hora, `sincronizar()` las REORDENA en su sitio (`reorder_child_after`
// mueve el widget sin destruirlo, así que el foco sigue donde estaba) y refresca
// rangos, iconos y «ahora». Antes la lista solo se reordenaba al volver a entrar,
// y la tarjeta seguía enlazada a la hora ORIGINAL: la segunda edición de un mismo
// tramo no encontraba su hora en la config y no hacía nada, sin ningún error.

import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import {
  wallpapersConfig, ahoraFranjas, listWallpapers, renombrarGrupo, anadirTramo,
  borrarTramo, moverTramo, repartirTramos, alternarEnTramo, borrarGrupo, applyGrupo,
  reevaluar,
} from "../../../data/wallpaperConfig"
import {
  aMinutos, aHora, rutasAgrupadas, tramoVigente, vigente, horaParaTramoNuevo,
  fasePorHora, plantillasDeTramos, type Grupo, type Tramo,
} from "../../../data/wallpaperSchedule"
import {
  boton, cabeceraVuelta, campoHora, columna, etiqueta, fila, miniatura, nombreDe,
} from "./comunes"
import { vaciarCaja } from "../../shared/gtkUtils"
import { vaciarArbol } from "../../../../../utilidades/vaciarWidget"
import { SelectorFondo } from "./SelectorFondo"

const CHIP_W = 92
const CHIP_H = 52

// Nerd Font: sol, atardecer y luna. Se eligen por la hora de inicio del tramo.
const ICONOS_FASE = { dia: "\u{F0599}", tarde: "\u{F059A}", noche: "\u{F0594}" }

/** Lo que `sincronizar()` mantiene al día de una tarjeta de tramo. `start` es la hora ACTUAL. */
interface Tarjeta {
  start: string
  caja: Gtk.Box
  icono: Gtk.Label
  rango: Gtk.Label
  ahora: Gtk.Label
  hora: Gtk.Entry
}

function tira(): Gtk.FlowBox {
  const t = new Gtk.FlowBox({ cssClasses: ["rice-tira"] })
  t.selection_mode = Gtk.SelectionMode.NONE
  t.column_spacing = 6
  t.row_spacing = 6
  t.min_children_per_line = 2
  t.max_children_per_line = 5
  return t
}

/**
 * Miniatura de una imagen del tramo: pulsarla abre su ficha (énfasis y colores) y
 * la × de la esquina, siempre visible, la quita del tramo.
 */
function miniaturaQuitable(path: string, alAbrir: () => void, alQuitar: () => void): Gtk.Overlay {
  const b = new Gtk.Button({ cssClasses: ["rice-chip-img-btn"] })
  b.set_child(miniatura(path, CHIP_W, CHIP_H))
  b.connect("clicked", alAbrir)

  // La × va en un overlay PROPIO y no dentro del de `miniatura`: la imagen se añade
  // a ese cuando termina de cargar y taparía la × (el último hijo queda encima). Es
  // un botón aparte, encima del de la ficha: un clic en ella no abre la ficha.
  const caja = new Gtk.Overlay()
  caja.set_child(b)
  const x = new Gtk.Button({ label: "×", cssClasses: ["rice-quitar"] })
  x.set_halign(Gtk.Align.END)
  x.set_valign(Gtk.Align.START)
  x.connect("clicked", alQuitar)
  caja.add_overlay(x)
  return caja
}

export function EditorGrupo(
  gid: string, alVolver: () => void, alAbrirFondo: (path: string) => void,
): Gtk.Widget {
  const raiz = columna(0, ["rice-editor"])
  // El editor entero se esconde mientras el selector de fondos ocupa su sitio.
  const editor = columna(0)
  const cuerpo = columna(10)

  const grupoActual = (): Grupo | null =>
    wallpapersConfig.get().grupos.find(g => g.id === gid) ?? null

  // Hora del tramo recién añadido: tras reconstruir, su campo recibe el foco para
  // teclear la hora de una vez.
  let enfocarTramo: string | null = null

  // Se reasignan en cada `reconstruir()`; `sincronizar()` trabaja sobre ellos.
  const tarjetas = new Map<string, Tarjeta>()   // por hora ACTUAL del tramo
  let listaTramos = columna(8)
  let estadoAhora = etiqueta("", ["rice-estado"])

  /**
   * Pone al día lo que depende de las horas SIN destruir nada: orden de las
   * tarjetas, rango, icono, marca «ahora» y la línea de estado. Es lo que se llama
   * al confirmar una hora, momento en que reconstruir es un SIGSEGV.
   */
  const sincronizar = () => {
    const grupo = grupoActual()
    if (!grupo) return
    const ahora = ahoraFranjas.get()
    const enVigor = vigente(grupo.tramos, ahora)
    const n = grupo.tramos.length

    let previa: Gtk.Widget | null = null
    grupo.tramos.forEach((t, i) => {
      const tj = tarjetas.get(t.start)
      if (!tj) return
      listaTramos.reorder_child_after(tj.caja, previa)
      previa = tj.caja

      const inicio = aMinutos(t.start) ?? 0
      tj.rango.set_label(n === 1 ? "todo el día" : `hasta ${grupo.tramos[(i + 1) % n].start}`)
      tj.icono.set_label(ICONOS_FASE[fasePorHora(inicio)])
      const esVigente = enVigor?.start === t.start
      tj.ahora.set_visible(esVigente)
      if (esVigente) tj.caja.add_css_class("activa")
      else tj.caja.remove_css_class("activa")
    })

    const activo = tramoVigente(grupo, ahora)
    estadoAhora.set_label(activo.length > 0
      ? `Ahora sale: ${activo.map(nombreDe).join(", ")}`
      : "Ahora mismo este grupo no sale.")
    estadoAhora.remove_css_class(activo.length > 0 ? "dim" : "ok")
    estadoAhora.add_css_class(activo.length > 0 ? "ok" : "dim")
  }

  /** Sustituye el editor por el selector de fondos; elegir uno (o volver) lo cierra. */
  const abrirSelector = (start: string, reconstruir: () => void) => {
    const grupo = grupoActual()
    const tramo = grupo?.tramos.find(t => t.start === start)
    if (!grupo || !tramo) return

    // Candidatas = fondos sueltos + las que ya están en OTROS tramos de este grupo
    // (repetir una imagen en dos tramos es legítimo: "esta vale de día y de noche").
    const agrupadas = rutasAgrupadas(wallpapersConfig.get())
    const candidatas = [
      ...listWallpapers().filter(p => !agrupadas.has(p)),
      ...grupo.tramos.flatMap(t => t.paths),
    ].filter((p, idx, arr) => arr.indexOf(p) === idx && !tramo.paths.includes(p))

    // El desplazamiento es el de la sección: el selector empieza arriba y al cerrar
    // se vuelve a donde estaba el tramo.
    const marco = raiz.get_ancestor(Gtk.ScrolledWindow.$gtype) as Gtk.ScrolledWindow | null
    const ajuste = marco?.get_vadjustment()
    const posicion = ajuste?.get_value() ?? 0

    const cerrar = () => {
      raiz.remove(selector)
      vaciarArbol(selector)
      editor.set_visible(true)
      // Hasta el segundo frame el editor no tiene su altura y GTK recortaría el valor.
      let frames = 0
      raiz.add_tick_callback(() => {
        if (++frames < 2) return GLib.SOURCE_CONTINUE
        ajuste?.set_value(posicion)
        return GLib.SOURCE_REMOVE
      })
    }

    const selector = SelectorFondo(`Añadir fondo · tramo ${start}`, candidatas, path => {
      alternarEnTramo(gid, start, path)
      reevaluar()
      reconstruir()
      cerrar()
    }, cerrar)

    editor.set_visible(false)
    raiz.append(selector)
    ajuste?.set_value(0)
  }

  const tarjetaDeTramo = (grupo: Grupo, tramo: Tramo, reconstruir: () => void): Tarjeta => {
    const caja = columna(8, ["rice-tramo"])

    const cabecera = fila(8)
    const icono = etiqueta("", ["rice-tramo-icono"])
    icono.set_valign(Gtk.Align.CENTER)
    cabecera.append(icono)

    const tj: Tarjeta = {
      start: tramo.start,
      caja,
      icono,
      rango: etiqueta("", ["rice-rango"]),
      ahora: etiqueta("ahora", ["rice-chip-ahora"]),
      hora: campoHora(tramo.start, nueva => {
        // Enlazada a la hora ACTUAL de la tarjeta, no a la que tenía al nacer.
        if (!moverTramo(gid, tj.start, nueva)) return false
        tarjetas.delete(tj.start)
        tj.start = nueva
        tarjetas.set(nueva, tj)
        reevaluar()
        sincronizar()
      }),
    }
    tj.hora.set_valign(Gtk.Align.CENTER)
    cabecera.append(tj.hora)
    tj.rango.set_hexpand(true)
    tj.rango.set_valign(Gtk.Align.CENTER)
    cabecera.append(tj.rango)
    tj.ahora.set_valign(Gtk.Align.CENTER)
    cabecera.append(tj.ahora)

    // El último tramo que queda no se puede borrar: un grupo sin tramos no
    // tiene forma de volver a tener imágenes desde esta UI.
    if (grupo.tramos.length > 1) {
      const quitar = new Gtk.Button({ cssClasses: ["rice-icon-btn"] })
      quitar.set_child(new Gtk.Image({ iconName: "user-trash-symbolic" }))
      quitar.set_valign(Gtk.Align.CENTER)
      quitar.connect("clicked", () => {
        borrarTramo(gid, tj.start)
        reevaluar()
        reconstruir()
      })
      cabecera.append(quitar)
    }
    caja.append(cabecera)

    // Imágenes del tramo + tile «Añadir».
    const imagenes = tira()
    for (const path of tramo.paths) {
      imagenes.append(miniaturaQuitable(path, () => alAbrirFondo(path), () => {
        alternarEnTramo(gid, tj.start, path)
        reevaluar()
        reconstruir()
      }))
    }
    const anadir = boton("+ Añadir", ["rice-add-tile"], () => abrirSelector(tj.start, reconstruir))
    anadir.set_size_request(CHIP_W, CHIP_H)
    imagenes.append(anadir)
    caja.append(imagenes)

    if (tramo.paths.length === 0) {
      caja.append(etiqueta("Sin imágenes: a estas horas el grupo no sale.", ["rice-help", "dim"]))
    }
    return tj
  }

  const reconstruir = () => {
    vaciarCaja(cuerpo)
    tarjetas.clear()

    const grupo = grupoActual()
    if (!grupo) { alVolver(); return }

    // ── Nombre ────────────────────────────────────────────────────────────────
    const nombre = new Gtk.Entry({
      text: grupo.nombre, cssClasses: ["rice-nombre", "grande"], hexpand: true,
    })
    // Se compara con el último guardado, no con el de cuando se pintó (ver `campoHora`).
    let aceptado = grupo.nombre
    const confirmarNombre = () => {
      const t = nombre.get_text().trim()
      if (!t) nombre.set_text(aceptado)
      else if (t !== aceptado) {
        renombrarGrupo(gid, t)
        aceptado = t
      }
    }
    nombre.connect("activate", confirmarNombre)
    const foco = new Gtk.EventControllerFocus()
    foco.connect("leave", confirmarNombre)
    nombre.add_controller(foco)
    cuerpo.append(nombre)

    cuerpo.append(etiqueta(
      "Cada tramo dura desde su hora hasta el inicio del siguiente. Con varias " +
      "imágenes en un tramo se elige una al azar; sin imágenes, el grupo no sale " +
      "en ese tramo.", ["rice-help"]))

    estadoAhora = etiqueta("", ["rice-estado"])
    cuerpo.append(estadoAhora)

    // ── Plantillas: solo con el tramo único de un grupo recién creado ─────────
    if (grupo.tramos.length === 1) {
      const plantillas = columna(4, ["rice-plantillas"])
      plantillas.append(etiqueta("Reparte el día en tramos:", ["rice-subtitle"]))
      const botones = fila(6)
      for (const p of plantillasDeTramos(wallpapersConfig.get())) {
        botones.append(boton(p.nombre, ["rice-btn"], () => {
          repartirTramos(gid, p.inicios)
          reevaluar()
          reconstruir()
        }))
      }
      plantillas.append(botones)
      cuerpo.append(plantillas)
    }

    // ── Tramos ────────────────────────────────────────────────────────────────
    listaTramos = columna(8)
    for (const tramo of grupo.tramos) {
      const tj = tarjetaDeTramo(grupo, tramo, reconstruir)
      tarjetas.set(tramo.start, tj)
      listaTramos.append(tj.caja)
    }
    cuerpo.append(listaTramos)
    sincronizar()

    // ── Acciones del grupo ────────────────────────────────────────────────────
    const acciones = fila(8, ["rice-acciones"])
    acciones.append(boton("+ Añadir tramo", ["rice-btn"], () => {
      const actual = grupoActual()
      if (!actual) return
      const hora = aHora(horaParaTramoNuevo(actual.tramos.map(t => aMinutos(t.start) ?? 0)))
      anadirTramo(gid, hora)
      enfocarTramo = hora
      reconstruir()
    }))
    acciones.append(boton("Aplicar ahora", ["rice-btn"], () => applyGrupo(gid)))

    const deshacer = boton("Deshacer grupo", ["rice-btn", "peligro"], () => {
      // Las imágenes vuelven a ser fondos sueltos; no se borra ningún fichero.
      borrarGrupo(gid)
      reevaluar()
      alVolver()
    })
    deshacer.set_tooltip_text("Sus imágenes vuelven a ser fondos sueltos. No se borra ningún archivo.")
    acciones.append(deshacer)
    cuerpo.append(acciones)

    if (enfocarTramo) {
      const hora = tarjetas.get(enfocarTramo)?.hora
      enfocarTramo = null
      // Aún sin asignar: el foco hay que pedirlo cuando el widget ya está en pantalla.
      if (hora) GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        if (hora.get_mapped()) { hora.grab_focus(); hora.select_region(0, -1) }
        return GLib.SOURCE_REMOVE
      })
    }
  }

  editor.append(cabeceraVuelta("Grupo", alVolver))
  editor.append(cuerpo)
  raiz.append(editor)
  reconstruir()
  return raiz
}
