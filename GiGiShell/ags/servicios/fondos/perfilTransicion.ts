// servicios/fondos/perfilTransicion.ts — la mitad AGS de la transición «perfil».
//
// Quien recorta y guarda es `transicion-fondo/perfil.py`; quien anima es el binario Rust, que lee
// la caché sin preguntar a nadie. Aquí solo se le dan órdenes al script desde Ajustes > Wallpapers,
// y NUNCA solas: recortar un fondo pide ~7,5 GB de RAM durante ~7 s, así que lo lanza el usuario.
//
// El trabajo en curso y la cola viven en este módulo y no en la sección: preparar varios fondos dura
// minutos y cerrar Ajustes desmonta la sección. La cola sigue, y si acaba sin nadie mirando, avisa.
// Ni temporizadores ni vigilantes: el estado se relee al abrir la sección y al acabar cada orden.

import { createState } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import { RAIZ_REPO } from "../../utilidades/rutas"
import { listWallpapers } from "../../modulos/orion/data/wallpaperConfig"
import { seccionAjustes, settingsPanelVisible } from "../../estado/shell"
import { formatearTexto } from "../../textos/formatear"
import { prioridadNormal } from "../../utilidades/prioridadNormal"
import textos from "../../textos/ajustes/wallpapers.json" with { type: "json" }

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
  | { tipo: "preparar"; ruta: string; hecho: number }
  | null

/** Por qué se cortó la última orden; "" si acabó bien. */
export type AvisoPerfil = "" | "sinRam" | "sinModelo" | "error"

const [estadoPerfil, setEstadoPerfil] = createState<EstadoPerfil | null>(null)
const [trabajoPerfil, setTrabajoPerfil] = createState<TrabajoPerfil>(null)
const [avisoPerfil, setAvisoPerfil] = createState<AvisoPerfil>("")
/** Rutas que esperan turno, sin la que se está preparando. */
const [colaPerfil, setColaPerfil] = createState<string[]>([])
export { estadoPerfil, trabajoPerfil, avisoPerfil, colaPerfil }

/** `execAsync` lanza SÍNCRONO si el binario no existe (ver ags/CLAUDE.md): aquí siempre es rechazo. */
function script(...args: string[]): Promise<string> {
  try {
    if (!GLib.find_program_in_path("python3")) return Promise.reject(new Error("falta python3"))
    return execAsync(prioridadNormal(["python3", SCRIPT, ...args]))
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

/**
 * Añade fondos a la cola y la arranca si está parada. Se procesan de uno en uno: cada recorte pide
 * ~7,5 GB de RAM. Los que ya esperan o se están preparando no se repiten.
 */
export function encolarFondos(rutas: string[]): void {
  const trabajo = trabajoPerfil.get()
  if (trabajo && trabajo.tipo !== "preparar") return
  const cola = colaPerfil.get()
  const nuevos = rutas.filter((r) => r !== trabajo?.ruta && !cola.includes(r))
  if (nuevos.length === 0) return
  setColaPerfil([...cola, ...nuevos])
  if (!trabajo) void procesarCola()
}

/** Quita un fondo que aún espera. El que ya se está preparando no se puede cortar. */
export function cancelarFondo(ruta: string): void {
  setColaPerfil(colaPerfil.get().filter((r) => r !== ruta))
}

/** Quita todos los que esperan; el que está en curso termina. */
export function cancelarCola(): void {
  setColaPerfil([])
}

async function procesarCola(): Promise<void> {
  setAvisoPerfil("")
  let hechos = 0
  let fallos = 0
  let corte: AvisoPerfil = ""
  try {
    // La cola se relee en cada vuelta: puede crecer o menguar mientras se prepara un fondo.
    while (colaPerfil.get().length > 0) {
      const [ruta, ...resto] = colaPerfil.get()
      // Primero el trabajo: al revés, la fila pasaría un instante por «Sin preparar».
      setTrabajoPerfil({ tipo: "preparar", ruta, hecho: hechos + fallos })
      setColaPerfil(resto)
      try {
        await script("preparar", ruta)
        hechos++
      } catch (e) {
        console.error(`perfil: preparar ${ruta}: ${e}`)
        fallos++
        const aviso = avisoDe(e)
        setAvisoPerfil(aviso)
        // Sin RAM o sin modelo, los siguientes fallarían igual.
        if (aviso !== "error") {
          corte = aviso
          cancelarCola()
        }
      }
      await refrescarPerfil()
      // Lo añadido durante ese refresco vuelve a intentarlo: es una petición nueva del usuario.
      if (colaPerfil.get().length > 0) corte = ""
    }
  } finally {
    setTrabajoPerfil(null)
  }
  if (!viendoWallpapers()) notificarFin(hechos, fallos, corte)
}

const viendoWallpapers = () => settingsPanelVisible.get() && seccionAjustes.get() === "wallpapers"

/** Solo si el usuario no está viendo la sección, que ya enseña el resultado. */
function notificarFin(hechos: number, fallos: number, corte: AvisoPerfil): void {
  const t = textos.avisoCola
  const partes = [hechos === 1 ? t.preparado : formatearTexto(t.preparados, { n: hechos })]
  if (corte === "sinRam") partes.push(textos.perfil.avisoSinRam)
  else if (corte === "sinModelo") partes.push(textos.perfil.avisoSinModelo)
  else if (fallos > 0) partes.push(formatearTexto(t.fallos, { n: fallos }))
  const titulo = corte ? t.tituloDetenida : fallos > 0 ? t.tituloFallos : t.titulo
  try {
    execAsync(["notify-send", "-a", "Fondos", "-h", "string:x-gigishell-source:system",
      "-h", "string:x-gigishell-event:fondos.cola-preparada", titulo, partes.join(" ")])
      .catch((e) => console.error(`perfil: aviso: ${e}`))
  } catch (e) {
    console.error(`perfil: aviso: ${e}`)
  }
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
    await script("usar", ruta, usar ? "si" : "no")
  } catch (e) {
    console.error(`perfil: usar: ${e}`)
  }
  await refrescarPerfil()
}
