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

/** Miniatura con una × siempre visible: pulsarla la quita del tramo. */
function miniaturaQuitable(path: string, alQuitar: () => void): Gtk.Button {
  // La × va en un overlay PROPIO y no dentro del de `miniatura`: la imagen se añade
  // a ese cuando termina de cargar y taparía la × (el último hijo queda encima).
  const caja = new Gtk.Overlay()
  caja.set_child(miniatura(path, CHIP_W, CHIP_H))
  const x = new Gtk.Label({ label: "×", cssClasses: ["rice-quitar"] })
  x.set_halign(Gtk.Align.END)
  x.set_valign(Gtk.Align.START)
  x.set_can_target(false)
  caja.add_overlay(x)

  const b = new Gtk.Button({ cssClasses: ["rice-chip-img-btn"] })
  b.set_child(caja)
  b.set_tooltip_text(`${nombreDe(path)} — quitar de este tramo`)
  b.connect("clicked", alQuitar)
  return b
}

export function EditorGrupo(gid: string, alVolver: () => void): Gtk.Widget {
  const raiz = columna(0, ["rice-editor"])
  const cuerpo = columna(10)

  const grupoActual = (): Grupo | null =>
    wallpapersConfig.get().grupos.find(g => g.id === gid) ?? null

  // Sub-vista "añadir imagen a este tramo". Se guarda cuál está abierta (por su
  // hora) para que reconstruir no la cierre: se abre y se cierra con botones.
  let selectorAbiertoEn: string | null = null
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

  const tarjetaDeTramo = (
    grupo: Grupo, tramo: Tramo, sueltos: string[], reconstruir: () => void,
  ): Tarjeta => {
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
      imagenes.append(miniaturaQuitable(path, () => {
        alternarEnTramo(gid, tj.start, path)
        reevaluar()
        reconstruir()
      }))
    }
    const abierto = selectorAbiertoEn === tramo.start
    const anadir = boton(abierto ? "Cancelar" : "+ Añadir", ["rice-add-tile"], () => {
      selectorAbiertoEn = abierto ? null : tj.start
      reconstruir()
    })
    anadir.set_size_request(CHIP_W, CHIP_H)
    imagenes.append(anadir)
    caja.append(imagenes)

    if (tramo.paths.length === 0 && !abierto) {
      caja.append(etiqueta("Sin imágenes: a estas horas el grupo no sale.", ["rice-help", "dim"]))
    }

    // Selector de imágenes: candidatas = fondos sueltos + las que ya están en
    // OTROS tramos de este grupo (repetir una imagen en dos tramos es legítimo:
    // "esta vale de día y de noche").
    if (abierto) {
      const candidatas = [
        ...sueltos,
        ...grupo.tramos.flatMap(t => t.paths),
      ].filter((p, idx, arr) => arr.indexOf(p) === idx && !tramo.paths.includes(p))

      if (candidatas.length === 0) {
        caja.append(etiqueta("No queda ningún fondo libre que añadir.", ["rice-help", "dim"]))
      } else {
        caja.append(etiqueta("Elige una imagen:", ["rice-help"]))
        const picker = tira()
        picker.add_css_class("picker")
        for (const path of candidatas) {
          const b = new Gtk.Button({ cssClasses: ["rice-chip-img-btn"] })
          b.set_child(miniatura(path, CHIP_W, CHIP_H))
          b.set_tooltip_text(nombreDe(path))
          b.connect("clicked", () => {
            alternarEnTramo(gid, tj.start, path)
            selectorAbiertoEn = null
            reevaluar()
            reconstruir()
          })
          picker.append(b)
        }
        // Con 40 fondos el selector empujaba el resto del editor fuera de pantalla.
        const marco = new Gtk.ScrolledWindow({ cssClasses: ["rice-picker-scroll"] })
        marco.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        marco.set_max_content_height(190)
        marco.set_propagate_natural_height(true)
        marco.set_child(picker)
        caja.append(marco)
      }
    }
    return tj
  }

  const reconstruir = () => {
    let hijo = cuerpo.get_first_child()
    while (hijo) { const sig = hijo.get_next_sibling(); cuerpo.remove(hijo); hijo = sig }
    tarjetas.clear()

    const grupo = grupoActual()
    if (!grupo) { alVolver(); return }

    // ── Nombre ────────────────────────────────────────────────────────────────
    const nombre = new Gtk.Entry({
      text: grupo.nombre, cssClasses: ["rice-nombre", "grande"], hexpand: true,
    })
    const confirmarNombre = () => {
      const t = nombre.get_text().trim()
      if (t && t !== grupo.nombre) renombrarGrupo(gid, t)
      else if (!t) nombre.set_text(grupo.nombre)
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
    const agrupadas = rutasAgrupadas(wallpapersConfig.get())
    const sueltos = listWallpapers().filter(p => !agrupadas.has(p))

    listaTramos = columna(8)
    for (const tramo of grupo.tramos) {
      const tj = tarjetaDeTramo(grupo, tramo, sueltos, reconstruir)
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

  raiz.append(cabeceraVuelta("Grupo", alVolver))
  raiz.append(cuerpo)
  reconstruir()
  return raiz
}
