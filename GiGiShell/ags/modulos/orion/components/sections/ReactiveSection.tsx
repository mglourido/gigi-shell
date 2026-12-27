// Sección "reactiva": lista de resultados de `search/`, montada cuando una
// búsqueda no es inline para la sección actual (ver `setQuery` en
// `../../state.ts`, que redirige aquí y recuerda de dónde venías).

import { onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import {
  searchResults,
  setSection,
  hidePanel,
  showAppContext,
  hideRightPanel,
  contextoDeCarpeta,
} from "../../state"
import type { SearchResult } from "../../search"
import { activarDobleClic } from "../shared/dobleClic"
import { registrarAtajo } from "../../data/historial"
import { crearIconoApp } from "../shared/tarjetaApp"
import { vaciarArbol } from "../../../../utilidades/vaciarWidget"
import type {
  ElementoNavegacionBusqueda,
  NavegacionBusqueda,
} from "../shared/NavegacionBusqueda"

function mostrarContextoApp(resultado: SearchResult): void {
  if (resultado.meta?.rutaCarpeta) {
    showAppContext(contextoDeCarpeta(resultado))
    return
  }
  const nombreEjecutable = resultado.meta?.execName ?? ""
  showAppContext({
    id: resultado.id,
    name: resultado.title,
    iconName: resultado.iconName ?? "application-x-executable",
    gicon: resultado.icon ?? null,
    execRaw: resultado.meta?.exec ?? "",
    execName: nombreEjecutable,
    appId: resultado.meta?.appId ?? resultado.id,
    desktopFile: resultado.meta?.desktopFile ?? "",
    rutaEjecutable: resultado.meta?.rutaEjecutable,
    enExplorador: !!resultado.meta?.explorador,
    launch: () => resultado.action(),
  })
}

function navegarDesde(resultado: SearchResult, destino: NonNullable<SearchResult["navigateTo"]>): void {
  const binding = resultado.meta?.kbBinding
  if (binding) registrarAtajo(binding, resultado.meta?.kbDescripcion ?? resultado.title)
  setSection(destino)
}

function activarResultado(resultado: SearchResult): void {
  if (resultado.navigateTo) {
    navegarDesde(resultado, resultado.navigateTo)
    return
  }
  ejecutar(resultado)
}

/** Ejecuta la fila y cierra Orion, salvo las que lo mantienen abierto (entrar en una carpeta). */
function ejecutar(resultado: SearchResult): void {
  resultado.action()
  if (!resultado.mantieneAbierto) hidePanel()
}

function crearFila(
  resultado: SearchResult,
  navegacion: NavegacionBusqueda,
): { contenedor: Gtk.Box; navegable: ElementoNavegacionBusqueda } {
  // Una carpeta del explorador de rutas se comporta como una app: clic = ficha,
  // doble clic = abrir (entrar en ella).
  const esApp = !!resultado.meta?.exec || !!resultado.meta?.rutaCarpeta

  const contenedor = new Gtk.Box({ cssClasses: ["rx-result-row"] })
  const boton = new Gtk.Button({ cssClasses: ["rx-item"], hexpand: true })
  const fila = new Gtk.Box({ cssClasses: ["rx-row"], spacing: 12 })

  // Icono
  const contenedorIcono = new Gtk.Box({ cssClasses: ["rx-icon-wrap"], valign: Gtk.Align.CENTER })
  contenedorIcono.append(crearIconoApp(resultado.icon, resultado.iconName ?? "application-x-executable", 26))
  fila.append(contenedorIcono)

  // Texto
  const columnaTexto = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true })
  columnaTexto.append(new Gtk.Label({ label: resultado.title, cssClasses: ["rx-title"], halign: Gtk.Align.START, ellipsize: 3 }))
  if (resultado.subtitle) {
    // Un ejecutable suelto lleva debajo su CARPETA (ya acortada a un techo de
    // caracteres en `carpetaCorta`), en letra más pequeña. La elipsis va en
    // medio y no al final: de una ruta interesan el principio y la carpeta que
    // lo contiene, y `maxWidthChars` impide que una ruta larga ensanche Orion.
    const rutaCompleta = resultado.meta?.rutaEjecutable ?? resultado.meta?.rutaCarpeta
    const esRuta = !!rutaCompleta
    columnaTexto.append(new Gtk.Label({
      label: resultado.subtitle,
      cssClasses: esRuta ? ["rx-subtitle", "rx-ruta"] : ["rx-subtitle"],
      halign: Gtk.Align.START,
      ellipsize: esRuta ? 2 : 3,
      maxWidthChars: esRuta ? 44 : -1,
      tooltipText: esRuta ? rutaCompleta : null,
    }))
  }
  fila.append(columnaTexto)
  boton.set_child(fila)

  const navegable: ElementoNavegacionBusqueda = {
    marcarSeleccionado: (seleccionado) => {
      if (seleccionado) boton.add_css_class("seleccionado")
      else boton.remove_css_class("seleccionado")
    },
    previsualizar: () => {
      if (esApp) mostrarContextoApp(resultado)
      else hideRightPanel()
    },
    enfocar: () => boton.grab_focus(),
    activar: () => activarResultado(resultado),
  }

  // Ratón y accesibilidad también entran por el modelo único; el foco de
  // GTK nunca pinta una selección paralela por su cuenta.
  boton.connect("notify::has-focus", () => {
    if (boton.has_focus) navegacion.seleccionarResultado(navegable, false)
  })

  const estaSuprimido = esApp
    ? activarDobleClic(boton, () => {
      navegacion.seleccionarResultado(navegable, false)
      ejecutar(resultado)
    })
    : null

  boton.connect("clicked", () => {
    navegacion.seleccionarResultado(navegable)
    if (estaSuprimido?.()) return
    if (resultado.navigateTo) {
      navegarDesde(resultado, resultado.navigateTo)
    } else if (!esApp) {
      ejecutar(resultado)
    } else {
      mostrarContextoApp(resultado)
    }
  })

  contenedor.append(boton)
  return { contenedor, navegable }
}

export function ReactiveSection(
  navegacion: NavegacionBusqueda,
) {
  const contenido = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["rx-content"] })

  // Con ajuste de línea y techo de ancho: un aviso largo (el motivo de un error
  // de lectura) no puede ensanchar la layer, que no vuelve a encogerse sola.
  const etiquetaVacia = new Gtk.Label({
    label: "Sin resultados", cssClasses: ["rx-empty"],
    wrap: true, wrapMode: Pango.WrapMode.WORD_CHAR, maxWidthChars: 60,
    justify: Gtk.Justification.CENTER,
  })
  etiquetaVacia.visible = false
  contenido.append(etiquetaVacia)

  // Filas VIVAS por `resultado.id`, reutilizadas entre resoluciones en vez de
  // destruirse y recrearse en cada tecla (mismo criterio que el `<For>` con
  // `id` del resto del shell — ver la nota de identidad de objeto en el
  // ags/modulos/barra/CLAUDE.md). El id de un resultado (app o atajo) es estable de una
  // query a otra para la misma entidad, así que la fila —widgets, gestos,
  // handlers de foco ya conectados— sobrevive; solo se reordena.
  const filas = new Map<string, { contenedor: Gtk.Box; navegable: ElementoNavegacionBusqueda }>()

  function reconstruir(todos: SearchResult[]) {
    // Un resultado `soloTexto` no es una fila: es lo que dice la etiqueta.
    const aviso = todos.find(r => r.soloTexto)
    const resultados = todos.filter(r => !r.soloTexto)
    etiquetaVacia.label = aviso?.title ?? "Sin resultados"
    etiquetaVacia.visible = !!aviso || resultados.length === 0

    const idsNuevos = new Set(resultados.map(r => r.id))
    for (const [id, fila] of filas) {
      if (!idsNuevos.has(id)) {
        contenido.remove(fila.contenedor)
        vaciarArbol(fila.contenedor)
        filas.delete(id)
      }
    }

    const navegables: ElementoNavegacionBusqueda[] = []
    let anterior: Gtk.Widget | null = null // `null` = al principio de la caja
    for (const resultado of resultados) {
      let fila = filas.get(resultado.id)
      if (!fila) {
        fila = crearFila(resultado, navegacion)
        filas.set(resultado.id, fila)
        contenido.append(fila.contenedor)
      }
      contenido.reorder_child_after(fila.contenedor, anterior)
      anterior = fila.contenedor
      navegables.push(fila.navegable)
    }
    // El texto va debajo de las filas que haya (la carpeta actual, si está vacía).
    contenido.reorder_child_after(etiquetaVacia, anterior)
    navegacion.establecerResultados(navegables)
  }

  onCleanup(searchResults.subscribe(() => reconstruir(searchResults.get())))
  reconstruir(searchResults.get())

  return contenido
}
