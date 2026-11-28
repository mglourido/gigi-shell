// servicios/fondos/perfilTransicion.ts — la mitad AGS de la transición «perfil».
//
// Quien recorta y guarda es `transicion-fondo/perfil.py`; quien anima es el binario Rust, que lee
// la caché sin preguntar a nadie. Aquí solo se le dan órdenes al script desde Ajustes > Wallpapers,
// y NUNCA solas: recortar un fondo pide ~7,5 GB de RAM durante ~7 s, así que lo lanza el usuario.
//
// El estado de un trabajo vive en este módulo y no en la sección: preparar una tanda dura minutos
// y cerrar Ajustes desmonta la sección. Al volver, la sección encuentra el trabajo en curso.
// Ni temporizadores ni vigilantes: el estado se relee al abrir la sección y al acabar cada orden.

import { createState } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import { RAIZ_REPO } from "../../utilidades/rutas"
import { listWallpapers } from "../../modulos/orion/data/wallpaperConfig"

const SCRIPT = `${RAIZ_REPO}/transicion-fondo/perfil.py`

export type EstadoFondoPerfil = "perfil" | "contagio" | "pendiente"

export interface FondoPerfil {
  ruta: string
  estado: EstadoFondoPerfil
  /** Fuera de `~/.config/gigishell/fondos-sin-perfil.txt`. */
  usar: boolean
}

export interface EstadoPerfil {
  instalado: boolean
  cacheBytes: number
  limiteBytes: number
  ramDisponible: number
  ramNecesaria: number
  fondos: FondoPerfil[]
}

export type TrabajoPerfil =
  | { tipo: "instalar" | "desinstalar" | "vaciar" }
  | { tipo: "preparar"; ruta: string; hecho: number; total: number }
  | null

/** Por qué se cortó la última orden; "" si acabó bien. */
export type AvisoPerfil = "" | "sinRam" | "sinModelo" | "error"

const [estadoPerfil, setEstadoPerfil] = createState<EstadoPerfil | null>(null)
const [trabajoPerfil, setTrabajoPerfil] = createState<TrabajoPerfil>(null)
const [avisoPerfil, setAvisoPerfil] = createState<AvisoPerfil>("")
export { estadoPerfil, trabajoPerfil, avisoPerfil }

let detener = false

/** `execAsync` lanza SÍNCRONO si el binario no existe (ver ags/CLAUDE.md): aquí siempre es rechazo. */
function script(...args: string[]): Promise<string> {
  try {
    if (!GLib.find_program_in_path("python3")) return Promise.reject(new Error("falta python3"))
    return execAsync(["python3", SCRIPT, ...args])
  } catch (e) {
    return Promise.reject(e)
  }
}

function avisoDe(e: unknown): AvisoPerfil {
  const texto = String(e)
  if (texto.includes("perfil:sin-ram")) return "sinRam"
  if (texto.includes("perfil:sin-modelo")) return "sinModelo"
  return "error"
}

export async function refrescarPerfil(): Promise<void> {
  try {
    setEstadoPerfil(JSON.parse(await script("estado", ...listWallpapers())) as EstadoPerfil)
  } catch (e) {
    console.error(`perfil: estado: ${e}`)
  }
}

async function ordenSimple(tipo: "instalar" | "desinstalar" | "vaciar"): Promise<void> {
  if (trabajoPerfil.get()) return
  setAvisoPerfil("")
  setTrabajoPerfil({ tipo })
  try {
    await script(tipo)
  } catch (e) {
    console.error(`perfil: ${tipo}: ${e}`)
    setAvisoPerfil(avisoDe(e))
  } finally {
    setTrabajoPerfil(null)
    await refrescarPerfil()
  }
}

export const instalarPerfil = () => ordenSimple("instalar")
export const desinstalarPerfil = () => ordenSimple("desinstalar")
export const vaciarCachePerfil = () => ordenSimple("vaciar")

/** Uno a uno, para poder enseñar el progreso y parar entre dos. */
export async function prepararFondos(rutas: string[]): Promise<void> {
  if (trabajoPerfil.get() || rutas.length === 0) return
  setAvisoPerfil("")
  detener = false
  try {
    for (let i = 0; i < rutas.length && !detener; i++) {
      setTrabajoPerfil({ tipo: "preparar", ruta: rutas[i], hecho: i, total: rutas.length })
      try {
        await script("preparar", rutas[i])
      } catch (e) {
        console.error(`perfil: preparar ${rutas[i]}: ${e}`)
        const aviso = avisoDe(e)
        setAvisoPerfil(aviso)
        // Sin RAM o sin modelo, los siguientes fallarían igual.
        if (aviso !== "error") break
      }
      await refrescarPerfil()
    }
  } finally {
    setTrabajoPerfil(null)
  }
}

/** Para la tanda en cuanto acabe el fondo en curso (el recorte no se puede partir). */
export function detenerPreparacion() {
  detener = true
}

/** Borra la caché de un fondo: vuelve a «sin preparar». */
export async function olvidarFondo(ruta: string): Promise<void> {
  if (trabajoPerfil.get()) return
  try {
    await script("olvidar", ruta)
  } catch (e) {
    console.error(`perfil: olvidar: ${e}`)
  }
  await refrescarPerfil()
}

export async function usarPerfil(ruta: string, usar: boolean): Promise<void> {
  try {
    await script("usar", GLib.path_get_basename(ruta), usar ? "si" : "no")
  } catch (e) {
    console.error(`perfil: usar: ${e}`)
  }
  await refrescarPerfil()
}
