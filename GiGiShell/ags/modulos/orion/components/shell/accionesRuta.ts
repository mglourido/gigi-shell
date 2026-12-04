// Renombrar y mover a la papelera desde la ficha de una carpeta del explorador
// de rutas. Las dos piden algo en una tarjeta flotante (`modulos/confirmacion/`),
// que es una layer OVERLAY con teclado EXCLUSIVO, igual que Orion: por eso
// Orion se APARTA primero (`suspenderPanel` + `esperarOrionOculto`, la misma
// pareja que desinstalar; ver ags/modulos/orion/CLAUDE.md) y vuelve después al
// mismo sitio, con la consulta corregida si apuntaba a lo que ha cambiado.

import GLib from "gi://GLib"
import { searchQuery, suspenderPanel, reanudarPanel } from "../../state"
import { esperarOrionOculto } from "../../data/uninstall"
import { renombrarRuta, moverAPapelera, avisarError } from "../../data/rutas"
import {
  validarNombre, tramoSeleccionado, consultaTrasCambio, nombreDeRuta,
} from "../../data/rutas.modelo"
import { pedirNombre } from "../../../confirmacion/PedirNombre"
import { pedirConfirmacion } from "../../../confirmacion/Confirmacion"

const ICONO_LAPIZ = "\u{F03EB}"
const ICONO_PAPELERA = "\u{F01B4}"

// `GLib.Error` no hereda de `Error` en GJS, pero sí trae `message`.
function mensajeDe(e: unknown): string {
  const m = (e as { message?: unknown } | null)?.message
  return typeof m === "string" && m ? m : String(e)
}

/**
 * Aparta Orion, ejecuta `paso` y lo repone. `paso` devuelve la ruta nueva
 * (renombrar), `null` si se borró, o `undefined` si no cambió nada (cancelado o
 * error): en ese caso Orion vuelve exactamente como estaba.
 */
async function conOrionApartado(ruta: string, paso: () => Promise<string | null | undefined>): Promise<void> {
  const suspendido = suspenderPanel()
  const consulta = searchQuery.get()
  let cambio: string | null | undefined
  try {
    await esperarOrionOculto()
    cambio = await paso()
  } catch (e) {
    console.error("[orion] acción sobre ruta:", e)
  }
  if (!suspendido) return
  if (cambio === undefined) {
    reanudarPanel()
    return
  }
  // La ficha era de lo que ya no existe con ese nombre: se suelta y se repite
  // la consulta (corregida si estaba dentro de lo cambiado).
  reanudarPanel({
    soltarApp: true,
    consulta: consultaTrasCambio(consulta, ruta, cambio, GLib.get_home_dir()),
  })
}

export function renombrarDesdeOrion(ruta: string, esCarpeta: boolean): void {
  const actual = nombreDeRuta(ruta)
  void conOrionApartado(ruta, async () => {
    const nombre = await pedirNombre({
      icono: ICONO_LAPIZ,
      titulo: esCarpeta ? "Renombrar carpeta" : "Renombrar archivo",
      valor: actual,
      seleccion: tramoSeleccionado(actual, esCarpeta),
      aceptar: "Renombrar",
      validar: validarNombre,
    })
    if (nombre === null) return undefined
    try {
      return renombrarRuta(ruta, nombre)
    } catch (e) {
      avisarError("No se pudo renombrar", mensajeDe(e))
      return undefined
    }
  })
}

export function borrarDesdeOrion(ruta: string): void {
  void conOrionApartado(ruta, async () => {
    const si = await pedirConfirmacion({
      icono: ICONO_PAPELERA,
      titulo: `¿Mover «${nombreDeRuta(ruta)}» a la papelera?`,
      detalle: `${ruta}\nPodrás recuperarlo desde la papelera del gestor de archivos.`,
      aceptar: "Mover a la papelera",
    })
    if (!si) return undefined
    try {
      await moverAPapelera(ruta)
      return null
    } catch (e) {
      avisarError("No se pudo mover a la papelera", mensajeDe(e))
      return undefined
    }
  })
}
