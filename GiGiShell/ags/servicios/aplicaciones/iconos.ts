import type Gio from "gi://Gio"
import {
  archivoIconoUtilizable,
  existeEnTema,
  iconoOriginalNombrado,
  iconoSteamEnTemasInstalados,
  nombresIcono,
} from "./iconosSistema"
import {
  obtenerEntradaEscritorio,
  obtenerEntradaEscritorioPorCandidatos,
  type ClienteAplicacionLike,
} from "./entradasEscritorio"
import {
  nombreBaseAplicacion,
  normalizarIdentificadorAplicacion,
} from "./identificadores"

export { esIconoUtilizable } from "./iconosSistema"

function clasesCliente(cliente: ClienteAplicacionLike | null | undefined): string[] {
  const exactas = [cliente?.class, cliente?.initialClass ?? cliente?.initial_class]
    .map(normalizarIdentificadorAplicacion)
    .filter(Boolean)
  // Prioridad visual histórica: clases exactas actual/inicial antes que sus bases.
  return [...new Set([...exactas, ...exactas.map(nombreBaseAplicacion)].filter(Boolean))]
}

function nombreIconoSteam(clases: readonly string[]): string | null {
  for (const clase of clases) {
    const coincidencia = /steam_app_(\d+)/.exec(clase)
    if (coincidencia) return `steam_icon_${coincidencia[1]}`
  }
  return null
}

function elegirNombreIcono(icono: Gio.Icon | null | undefined, candidatos: readonly string[]): string | null {
  return nombresIcono(icono).find(existeEnTema) ?? candidatos.find(existeEnTema) ?? null
}

export function obtenerIconoOriginalAplicacion(
  cliente: ClienteAplicacionLike | null | undefined,
): Gio.Icon | null {
  const iconoEntrada = obtenerEntradaEscritorio(cliente)?.icono ?? null
  if (archivoIconoUtilizable(iconoEntrada)) return iconoEntrada

  for (const nombre of nombresIcono(iconoEntrada)) {
    const icono = iconoOriginalNombrado(nombre)
    if (icono) return icono
  }

  const clases = clasesCliente(cliente)
  const steam = nombreIconoSteam(clases)
  const candidatos = steam ? [steam, ...clases] : clases
  for (const nombre of candidatos) {
    const icono = iconoOriginalNombrado(nombre)
    if (icono) return icono
  }
  return steam ? iconoSteamEnTemasInstalados(steam) : null
}

export function obtenerNombreIconoAplicacion(
  cliente: ClienteAplicacionLike | null | undefined,
): string | null {
  const clases = clasesCliente(cliente)
  const steam = nombreIconoSteam(clases)
  return elegirNombreIcono(obtenerEntradaEscritorio(cliente)?.icono, steam ? [steam, ...clases] : clases)
}

export function obtenerIconoGenericoAplicacion(
  cliente: ClienteAplicacionLike | null | undefined,
): string {
  const clases = [cliente?.class, cliente?.initialClass ?? cliente?.initial_class]
    .map(normalizarIdentificadorAplicacion)
  const esWine = clases.some((clase) =>
    /(?:^|[._-])(?:wine|proton)(?:$|[._-])/.test(clase) || clase.endsWith(".exe"),
  )
  if (esWine) {
    for (const candidato of ["wine", "org.winehq.Wine"]) {
      if (existeEnTema(candidato)) return candidato
    }
  }

  for (const candidato of ["application-default-icon", "application-x-executable"]) {
    if (existeEnTema(candidato)) return candidato
  }
  return "application-x-executable"
}

/** Nombre del tema para aplicaciones que llegan sin cliente de Hyprland, como los streams de audio. */
export function nombreIconoDesdeCandidatos(candidatos: string[]): string | null {
  const entrada = obtenerEntradaEscritorioPorCandidatos(candidatos)
  return elegirNombreIcono(entrada?.icono, candidatos)
}
