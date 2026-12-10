import tamanosPersonalizados from "../../../config/tamanos_iconos.json" with { type: "json" }
import { candidatosIdentificadorAplicacion } from "../../../servicios/aplicaciones/identificadores"
import { obtenerEntradaEscritorio } from "../../../servicios/aplicaciones/entradasEscritorio"
import { obtenerGlifoAplicacion } from "../../../servicios/aplicaciones/glifos"
import {
  obtenerIconoGenericoAplicacion,
  obtenerIconoOriginalAplicacion,
  obtenerNombreIconoAplicacion,
} from "../../../servicios/aplicaciones/iconos"
import { esClienteJuego } from "../../../servicios/juegos/evidencia"
import { describirJuego, GLIFO_JUEGO } from "../../../servicios/juegos/iconos"
import { construirDescripcionEscritorio } from "./descripcion"
import type { ClienteEscritorio, IconoClienteEscritorio } from "./modelo"

/** Tamaño general de un icono de imagen y de un glifo de texto, en px lógicos. La imagen es la que
 *  desborda su hueco y pisa al glifo vecino (el globo del navegador), así que baja de 20; el
 *  glifo, que a 16 px quedaba menudo junto a una imagen, sube. Las imágenes van a 19 y no a 17
 *  porque con la pantalla a escala 1,25 el tema trae 22 y 24 px: 19 × 1,25 = 23,75 casi no se
 *  reescala y 17 × 1,25 = 21,25 sí, y se veía pequeño y con peor definición (medido a ojo). */
export const TAMANO_IMAGEN = 19
export const TAMANO_GLIFO = 18

// Los glifos se dimensionan con una clase `ws-tam-N` (`_barra.scss`), que solo existe en este rango.
const TAMANO_MINIMO = 8
const TAMANO_MAXIMO = 24

const TAMANOS: Record<string, number> = tamanosPersonalizados

/** Tamaño propio de la app en `config/tamanos_iconos.json` (mismos identificadores que
 *  `app_icons.json`, por prioridad), o `null` si usa el general. Vale para su glifo y para su imagen. */
function tamanoPersonalizado(
  ...identificadores: Array<string | null | undefined>
): number | null {
  for (const identificador of identificadores) {
    for (const candidato of candidatosIdentificadorAplicacion(identificador)) {
      const tamano = Math.round(Number(TAMANOS[candidato]))
      if (tamano >= TAMANO_MINIMO && tamano <= TAMANO_MAXIMO) return tamano
    }
  }
  return null
}

function construirDescripcion(cliente: ClienteEscritorio): string {
  const claseAplicacion = cliente.class ?? ""
  const nombreEntrada = obtenerEntradaEscritorio(cliente)?.nombre ?? ""
  const nombreAplicacion = nombreEntrada
    || (esClienteJuego(cliente) ? describirJuego(cliente).nombre : "")
  return construirDescripcionEscritorio({
    nombreAplicacion,
    claseAplicacion,
    claseInicial: cliente.initialClass ?? cliente.initial_class,
    titulo: cliente.title,
  })
}

export function obtenerIconosClientesEscritorio(
  clientes: readonly ClienteEscritorio[],
): IconoClienteEscritorio[] {
  return clientes
    .filter((cliente) => !!cliente.class)
    .map((cliente) => {
      const claseAplicacion = cliente.class ?? ""
      const comunes = {
        direccion: cliente.address,
        claseAplicacion,
        flotante: !!cliente.floating,
        // Función, no cadena: el tooltip es el único dato de la lista que nadie ve
        // hasta que el puntero se para encima, y el más caro de armar (regex sobre
        // el título, entrada .desktop y, si no la hay, detección de juego, que lee
        // /proc). Aplazarlo lo saca del camino de `actualizar()`, que corre ante
        // cualquier señal de Hyprland —incluido cruzar el ratón entre ventanas con
        // `follow_mouse`— y para TODOS los clientes del monitor. Al leer el cliente
        // vivo, además, el título que sale es el del momento del hover.
        descripcion: () => construirDescripcion(cliente),
      }
      const claseInicial = cliente.initialClass ?? cliente.initial_class
      const propio = tamanoPersonalizado(claseAplicacion, claseInicial)
      const tamanoGlifo = propio ?? TAMANO_GLIFO
      const tamanoImagen = propio ?? TAMANO_IMAGEN
      const glifo = obtenerGlifoAplicacion(claseAplicacion, claseInicial)
      if (glifo) {
        return { ...comunes, icono: glifo, iconoGio: null, esGlifo: true, tamano: tamanoGlifo }
      }

      const iconoOriginal = obtenerIconoOriginalAplicacion(cliente)
      if (iconoOriginal) {
        return {
          ...comunes,
          icono: iconoOriginal.to_string() ?? claseAplicacion,
          iconoGio: iconoOriginal,
          esGlifo: false,
          tamano: tamanoImagen,
        }
      }

      const nombreIcono = obtenerNombreIconoAplicacion(cliente)
      if (nombreIcono) {
        return { ...comunes, icono: nombreIcono, iconoGio: null, esGlifo: false, tamano: tamanoImagen }
      }
      if (esClienteJuego(cliente)) {
        return { ...comunes, icono: GLIFO_JUEGO, iconoGio: null, esGlifo: true, tamano: tamanoGlifo }
      }
      return {
        ...comunes,
        icono: obtenerIconoGenericoAplicacion(cliente),
        iconoGio: null,
        esGlifo: false,
        tamano: tamanoImagen,
      }
    })
}
