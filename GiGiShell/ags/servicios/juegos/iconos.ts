import type Gio from "gi://Gio"
import { obtenerEntradaEscritorio } from "../aplicaciones/entradasEscritorio"
import {
  esIconoUtilizable,
  obtenerNombreIconoAplicacion,
} from "../aplicaciones/iconos"
import { nombreBaseAplicacion } from "../aplicaciones/identificadores"
import type { ClienteConProceso } from "./evidencia"

export interface AparienciaJuego {
  nombre: string
  icono: Gio.Icon | null
  nombreIcono: string | null
}

export const GLIFO_JUEGO = "󰊴"

function embellecer(clase: string): string {
  return nombreBaseAplicacion(clase)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((palabra) => palabra.charAt(0).toUpperCase() + palabra.slice(1))
    .join(" ")
    .trim() || "Juego"
}

export function nombreJuego(
  cliente: ClienteConProceso | null | undefined,
  nombreEntrada: string | null,
): string {
  if (nombreEntrada) return nombreEntrada
  const titulo = (cliente?.title ?? "").trim()
  if (titulo && titulo.length <= 40) return titulo

  const clase = (cliente?.class ?? "").toLowerCase()
  const claseInicial = (cliente?.initialClass ?? cliente?.initial_class ?? "").toLowerCase()
  const esSteam = /steam_app_\d+/.test(clase) || /steam_app_\d+/.test(claseInicial)
  return esSteam ? "Juego de Steam" : embellecer(clase || claseInicial)
}

export function describirJuego(
  cliente: ClienteConProceso | null | undefined,
): AparienciaJuego {
  const entrada = obtenerEntradaEscritorio(cliente)
  const icono = entrada && esIconoUtilizable(entrada.icono) ? entrada.icono : null
  return {
    nombre: nombreJuego(cliente, entrada?.nombre ?? null),
    icono,
    nombreIcono: icono ? null : obtenerNombreIconoAplicacion(cliente),
  }
}
