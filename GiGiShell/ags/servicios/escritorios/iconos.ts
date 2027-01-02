import tamanosPersonalizados from "../../config/tamanos_iconos.json" with { type: "json" }
import { candidatosIdentificadorAplicacion } from "../aplicaciones/identificadores"
import { obtenerEntradaEscritorio } from "../aplicaciones/entradasEscritorio"
import { glifoDesdeCandidatos } from "../aplicaciones/glifos"
import {
  obtenerIconoGenericoAplicacion,
  obtenerIconoOriginalAplicacion,
  obtenerNombreIconoAplicacion,
} from "../aplicaciones/iconos"
import { esClienteJuego } from "../juegos/evidencia"
import { nombreJuego, GLIFO_JUEGO } from "../juegos/iconos"
import { construirDescripcionEscritorio } from "./descripcion"
import type { ClienteEscritorio, IconoClienteEscritorio } from "./modelo"

// Tamaños en píxeles lógicos. El ajuste visual se documenta en barra/CLAUDE.md.
export const TAMANO_IMAGEN = 19
export const TAMANO_GLIFO = 18

// Los glifos se dimensionan con una clase `ws-tam-N` (`_barra.scss`), que solo existe en este rango.
const TAMANO_MINIMO = 8
const TAMANO_MAXIMO = 24

const TAMANOS: Record<string, number> = tamanosPersonalizados

/** Tamaño del glifo o de la imagen según la configuración de la aplicación. */
function tamanoPersonalizado(candidatos: readonly string[]): number | null {
  for (const candidato of candidatos) {
    const tamano = Math.round(Number(TAMANOS[candidato]))
    if (tamano >= TAMANO_MINIMO && tamano <= TAMANO_MAXIMO) return tamano
  }
  return null
}

function construirDescripcion(cliente: ClienteEscritorio): string {
  const claseAplicacion = cliente.class ?? ""
  const nombreEntrada = obtenerEntradaEscritorio(cliente)?.nombre ?? ""
  const nombreAplicacion = nombreEntrada
    || (esClienteJuego(cliente) ? nombreJuego(cliente, null) : "")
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
  return clientes.flatMap((cliente) => {
    try {
      if (!cliente.class) return []
      return [crearIcono(cliente)]
    } catch (error) {
      console.error("[escritorios] no se pudo resolver un icono", error)
      return []
    }
  })
}

function crearIcono(cliente: ClienteEscritorio): IconoClienteEscritorio {
  const claseAplicacion = cliente.class ?? ""
  const comunes = {
    direccion: cliente.address,
    claseAplicacion,
    flotante: !!cliente.floating,
    // Se lee el cliente al pasar el puntero: el título sigue vivo y el foco no recalcula tooltips.
    descripcion: () => {
      try { return construirDescripcion(cliente) }
      catch (error) {
        console.error("[escritorios] no se pudo obtener el título de un icono", error)
        return ""
      }
    },
  }
  const claseInicial = cliente.initialClass ?? cliente.initial_class
  const candidatos = [claseAplicacion, claseInicial].flatMap(candidatosIdentificadorAplicacion)
  const propio = tamanoPersonalizado(candidatos)
  const tamanoGlifo = propio ?? TAMANO_GLIFO
  const tamanoImagen = propio ?? TAMANO_IMAGEN
  const glifo = glifoDesdeCandidatos(candidatos)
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
}
