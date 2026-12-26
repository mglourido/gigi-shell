// modulos/orion/components/sections/rice/EditorFondo.ts
//
// Ficha de un fondo: en qué franjas globales puede salir y el paso para
// convertirlo en un grupo (solo si está SUELTO), y su énfasis (`FichaEnfasis`).
//
// La misma ficha se abre desde una imagen de un grupo (`grupo` = su id): entonces
// sobran franjas, «Aplicar» y «Variantes» —de cuándo sale manda la línea del
// grupo— y se queda el énfasis, que es del fichero y no de su sitio.
//
// "Ninguna franja marcada" y "todas marcadas" significan lo mismo —apto siempre—
// y se guardan igual (sin entrada en la config). No es un descuido: guardar la
// lista completa ataría el fondo a los ids de HOY, así que al crear una franja
// nueva dejaría de ser apto en ella sin que nadie lo hubiera pedido. Ver
// `setFranjasDeFondo`.
//
// Convertirlo en grupo lo saca de la lista de fondos sueltos: un grupo es UNA
// entidad de cara al sorteo, y sus imágenes no pueden competir además por su
// cuenta (si no, agrupar cuatro variantes cuadruplicaría sus posibilidades).

import { createRoot, onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import {
  wallpapersConfig, ahoraFranjas, setFranjasDeFondo, crearGrupo, applyWallpaper,
  reevaluar,
} from "../../../data/wallpaperConfig"
import { esApto, franjaActual } from "../../../data/wallpaperSchedule"
import { FichaEnfasis } from "./FichaEnfasis"
import { FichaAjustes } from "./FichaAjustes"
import { esVideo } from "../../../../../servicios/fondos/formatosFondo"
import {
  boton, cabeceraVuelta, chip, columna, etiqueta, fila, miniatura, nombreDe, carpetaDe,
} from "./comunes"

// Miniatura 16:9. Con `halign START` mide lo que pide: sin eso el `Gtk.Overlay` se
// estiraba a todo el ancho del panel y la imagen salía recortada en una franja.
const FICHA_W = 176
const FICHA_H = 99

export function EditorFondo(
  path: string,
  alVolver: () => void,
  alAbrirGrupo: (gid: string) => void,
  alAbrirFranjas: () => void,
  grupo: string | null = null,
): Gtk.Widget {
  const raiz = columna(0, ["rice-editor"])
  const cuerpo = columna(10)

  const reconstruir = () => {
    let hijo = cuerpo.get_first_child()
    while (hijo) { const sig = hijo.get_next_sibling(); cuerpo.remove(hijo); hijo = sig }

    const cfg = wallpapersConfig.get()
    const ahora = ahoraFranjas.get()
    const declaradas = cfg.fondos[path]?.franjas ?? []
    const apto = esApto(cfg, path, ahora)
    const vigente = franjaActual(cfg, ahora)

    // ── Ficha: miniatura + estado + aplicar ───────────────────────────────────
    const ficha = fila(14, ["rice-ficha"])
    let vista = miniatura(path, FICHA_W, FICHA_H)
    vista.set_valign(Gtk.Align.START)
    ficha.append(vista)
    // Tras cambiar la corrección: la miniatura nueva (otra clave de caché) sustituye a la vieja.
    const renovarVista = () => {
      if (vista.get_parent() !== ficha) return
      const nueva = miniatura(path, FICHA_W, FICHA_H)
      nueva.set_valign(Gtk.Align.START)
      ficha.insert_child_after(nueva, vista)
      ficha.remove(vista)
      vista = nueva
    }
    // Énfasis y ajustes van en las dos fichas (suelto y de grupo): son del fichero.
    const apartadosDelFichero = () => {
      cuerpo.append(FichaEnfasis(path))
      cuerpo.append(FichaAjustes(path, "imagen", renovarVista))
      if (esVideo(path)) cuerpo.append(FichaAjustes(path, "video", renovarVista))
    }

    const datos = columna(8)
    datos.set_valign(Gtk.Align.CENTER)
    datos.set_hexpand(true)
    datos.append(etiqueta(`Carpeta: ${carpetaDe(path)}`, ["rice-help", "dim"]))
    if (grupo !== null) {
      const nombreGrupo = cfg.grupos.find(g => g.id === grupo)?.nombre ?? ""
      datos.append(etiqueta(`Imagen del grupo «${nombreGrupo}»`, ["rice-estado", "ok"]))
      ficha.append(datos)
      cuerpo.append(ficha)
      apartadosDelFichero()
      return
    }
    datos.append(etiqueta(
      apto ? "Puede salir ahora" : `No sale ahora (franja actual: ${vigente?.nombre ?? "—"})`,
      ["rice-estado", apto ? "ok" : "dim"]))
    const aplicar = boton("Aplicar ahora", ["rice-btn"], () => applyWallpaper(path))
    aplicar.set_halign(Gtk.Align.START)
    datos.append(aplicar)
    ficha.append(datos)
    cuerpo.append(ficha)

    // ── Franjas en las que puede salir ────────────────────────────────────────
    cuerpo.append(etiqueta("¿En qué franjas puede salir?", ["rice-subtitle", "rice-seccion"]))

    if (cfg.franjas.length === 0) {
      cuerpo.append(etiqueta(
        "Aún no hay franjas horarias (día, tarde, noche…), así que este fondo sale a " +
        "cualquier hora.", ["rice-help"]))
      const acciones = fila(8, ["rice-acciones"])
      acciones.append(boton("Configurar franjas", ["rice-btn"], alAbrirFranjas))
      cuerpo.append(acciones)
    } else {
      const chips = fila(6, ["rice-chips"])
      for (const f of cfg.franjas) {
        // Con la lista vacía el fondo es apto en todas, así que los chips se
        // pintan encendidos: enseñar "ninguna marcada" cuando el fondo sale a
        // todas horas sería mentir sobre el estado real.
        const marcada = declaradas.length === 0 || declaradas.includes(f.id)
        chips.append(chip(f.nombre, marcada, () => {
          const base = declaradas.length === 0 ? cfg.franjas.map(x => x.id) : declaradas
          const siguiente = base.includes(f.id)
            ? base.filter(x => x !== f.id)
            : [...base, f.id]
          setFranjasDeFondo(path, siguiente)
          reevaluar()
          pintar()
        }))
      }
      cuerpo.append(chips)
      const marcadas = cfg.franjas.filter(f => declaradas.length === 0 || declaradas.includes(f.id))
      cuerpo.append(etiqueta(
        marcadas.length === cfg.franjas.length
          ? "Sale a cualquier hora. Desmarca las franjas en las que no quieras verlo."
          : `Solo sale en: ${marcadas.map(f => f.nombre).join(", ")}.`,
        ["rice-help", "dim"]))
    }

    // ── Grupo ─────────────────────────────────────────────────────────────────
    cuerpo.append(etiqueta("Variantes", ["rice-subtitle", "rice-seccion"]))
    cuerpo.append(etiqueta(
      "Agrupa este fondo con otras versiones (día, tarde, noche…). Orion lo tratará " +
      "como un solo fondo y cambiará de versión según la hora.", ["rice-help"]))
    const acciones = fila(8, ["rice-acciones"])
    acciones.append(boton("Crear grupo con este fondo", ["rice-btn", "primario"], () => {
      alAbrirGrupo(crearGrupo(path))
    }))
    cuerpo.append(acciones)

    apartadosDelFichero()
  }

  // Cada pasada en su ámbito: los chips la repiten desde un clic y sus enlaces hay que soltarlos.
  let soltar = () => {}
  const pintar = () => {
    soltar()
    createRoot(desechar => { soltar = desechar; reconstruir() })
  }
  onCleanup(() => soltar())

  raiz.append(cabeceraVuelta(nombreDe(path), alVolver))
  raiz.append(cuerpo)
  pintar()
  return raiz
}
