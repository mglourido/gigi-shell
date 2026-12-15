// modulos/orion/components/sections/rice/FichaAjustes.ts
//
// Apartados «Imagen» (corrección: brillo, contraste…) y «Vídeo» (velocidad, tope de fps, volumen)
// de la ficha de un fondo. Los deslizadores salen de `ags/config/ajustes-fondo.json` vía
// `DEFINICIONES_FONDO` (rango, paso, neutro): un ajuste nuevo en ese JSON aparece aquí con solo
// añadir su texto a `TEXTOS`, y `hypr/scripts/lib/ajustes_fondo.py` (quien los traduce a filtros)
// lee el mismo fichero.
//
// Se guardan con RETARDO: un deslizador emite un valor por píxel, y cada valor guardado con el
// fondo puesto es una copia ajustada nueva (ffmpeg) y un acento por calcular. Se escribe cuando el
// usuario deja de moverlo, y entonces se refresca el fondo puesto y la miniatura de la ficha.
//
// ⚠️ Como en `FichaEnfasis`, nada se reconstruye al editar: el deslizador seguiría vivo en manos
// de GTK mientras se destruye desde su propia señal.

import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { conectarCambioDeslizador } from "../../../../../utilidades/deslizador"
import {
  DEFINICIONES_FONDO, acotar, valorDe, type GrupoAjustes,
} from "../../../../../servicios/fondos/ajustesFondo"
import { esVideo } from "../../../../../servicios/fondos/formatosFondo"
import {
  wallpapersConfig, setAjusteFondo, restablecerAjustesFondo, refrescarSiPuesto,
} from "../../../data/wallpaperConfig"
import { boton, columna, etiqueta, fila } from "./comunes"

/** Pausa tras el último movimiento antes de guardar y aplicar. */
const RETARDO_MS = 400

const TEXTOS: Record<GrupoAjustes, { titulo: string, ayuda: string, nombres: Record<string, string> }> = {
  imagen: {
    titulo: "Imagen",
    ayuda: "Se aplica antes de mostrar el fondo, y el acento sale de la imagen ya corregida.",
    nombres: {
      brillo: "Brillo", contraste: "Contraste", saturacion: "Saturación", gamma: "Gamma",
      tono: "Tono", temperatura: "Temperatura", desenfoque: "Desenfoque",
    },
  },
  video: {
    titulo: "Vídeo",
    ayuda: "Cómo se reproduce este vídeo de fondo.",
    nombres: { velocidad: "Velocidad", fps: "Tope de fps", volumen: "Volumen" },
  },
}

function decimalesDe(paso: number): number {
  return paso >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(paso) - 1e-9))
}

/** El número que se lee junto al deslizador, con su unidad. */
function textoValor(clave: string, v: number, paso: number): string {
  if (clave === "fps") return v === 0 ? "del vídeo" : `${v}`
  if (clave === "velocidad") return `${v.toFixed(2)}×`
  if (clave === "volumen") return v === 0 ? "silencio" : `${v} %`
  if (clave === "tono") return `${v}°`
  const n = v.toFixed(decimalesDe(paso))
  return v > 0 && clave !== "gamma" && clave !== "desenfoque" ? `+${n}` : n
}

/**
 * @param alAplicar se llama tras guardar un cambio (ya con la config nueva): la ficha renueva su
 *   miniatura, que se calcula sobre la imagen ajustada.
 */
export function FichaAjustes(path: string, grupo: GrupoAjustes, alAplicar: () => void): Gtk.Widget {
  const raiz = columna(6)
  const t = TEXTOS[grupo]
  const defs = DEFINICIONES_FONDO[grupo]
  const actuales = () => wallpapersConfig.get().fondos[path]?.[grupo]

  raiz.append(etiqueta(t.titulo, ["rice-subtitle", "rice-seccion"]))
  raiz.append(etiqueta(t.ayuda, ["rice-help"]))
  if (grupo === "imagen" && esVideo(path)) {
    raiz.append(etiqueta(
      "En un vídeo, temperatura y desenfoque se calculan en cada fotograma: gastan CPU todo el " +
      "tiempo que se ve.", ["rice-help", "dim"]))
  }
  if (grupo === "imagen") {
    raiz.append(etiqueta("Con desenfoque, el cambio a este fondo usa la transición «contagio».",
      ["rice-help", "dim"]))
  }

  // Lo que el usuario ha movido y aún no se ha guardado; se escribe todo junto al vencer el retardo.
  const pendientes = new Map<string, number>()
  let retardo = 0
  const guardar = (conVista = true) => {
    retardo = 0
    for (const [clave, v] of pendientes) setAjusteFondo(path, grupo, clave, v)
    pendientes.clear()
    refrescarSiPuesto(path)
    if (conVista) alAplicar()
    return GLib.SOURCE_REMOVE
  }
  // Si la ficha se cierra con un cambio en vuelo, se guarda igual (el usuario lo vio moverse), pero
  // sin tocar una vista que ya se va.
  raiz.connect("unrealize", () => {
    if (retardo !== 0) { GLib.source_remove(retardo); guardar(false) }
  })

  const ajustes: { clave: string, ajuste: Gtk.Adjustment, valor: Gtk.Label }[] = []
  let reflejando = false

  for (const [clave, def] of Object.entries(defs)) {
    const nombre = t.nombres[clave] ?? clave
    const linea = fila(10, ["rice-ajuste"])
    const titulo = etiqueta(nombre, ["rice-ajuste-nombre"])
    titulo.set_valign(Gtk.Align.CENTER)
    linea.append(titulo)

    const ajuste = new Gtk.Adjustment({
      lower: def.min, upper: def.max, stepIncrement: def.paso, pageIncrement: def.paso * 10,
    })
    ajuste.value = valorDe(grupo, actuales(), clave)
    const escala = new Gtk.Scale({
      orientation: Gtk.Orientation.HORIZONTAL, adjustment: ajuste, drawValue: false,
      digits: decimalesDe(def.paso), hexpand: true, valign: Gtk.Align.CENTER,
    })
    escala.cssClasses = ["qs-slider", "brightness"]
    // El neutro se marca: es al que hay que poder volver a ojo.
    escala.add_mark(def.valor, Gtk.PositionType.BOTTOM, null)
    linea.append(escala)

    const valor = etiqueta(textoValor(clave, ajuste.value, def.paso), ["rice-ajuste-valor"], 1)
    valor.set_valign(Gtk.Align.CENTER)
    linea.append(valor)

    conectarCambioDeslizador(escala, (crudo) => {
      if (reflejando) return
      const v = acotar(def, crudo)
      valor.set_label(textoValor(clave, v, def.paso))
      pendientes.set(clave, v)
      if (retardo !== 0) GLib.source_remove(retardo)
      retardo = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETARDO_MS, () => guardar())
    })
    ajustes.push({ clave, ajuste, valor })
    raiz.append(linea)
  }

  const restablecer = boton("Restablecer", ["rice-btn"], () => {
    if (retardo !== 0) { GLib.source_remove(retardo); retardo = 0 }
    pendientes.clear()
    reflejando = true
    for (const { clave, ajuste, valor } of ajustes) {
      ajuste.value = defs[clave].valor
      valor.set_label(textoValor(clave, defs[clave].valor, defs[clave].paso))
    }
    reflejando = false
    restablecerAjustesFondo(path, grupo)
    refrescarSiPuesto(path)
    alAplicar()
  })
  restablecer.set_halign(Gtk.Align.START)
  const acciones = fila(8, ["rice-acciones"])
  acciones.append(restablecer)
  raiz.append(acciones)

  return raiz
}
