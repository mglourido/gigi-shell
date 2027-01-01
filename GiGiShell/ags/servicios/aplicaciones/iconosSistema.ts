import Gdk from "gi://Gdk"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { observarCambiosAplicaciones } from "./entradasEscritorio"

type IconoConDatos = Gio.Icon & {
  get_file?(): Gio.File
  get_names?(): string[]
}

const observadores = new Set<() => void>()
let tema: Gtk.IconTheme | null = null
let vigilandoCatalogo = false
let avisoPendiente: number | null = null
let raicesHicolor: string[] | null = null
let raicesTemas: string[] | null = null
const originales = new Map<string, Gio.FileIcon | null>()
const arteSteam = new Map<string, Gio.FileIcon | null>()

// Un pack ajeno al tema activo puede cambiar sin emitir señales de GTK ni de GIO. Solo caducan las
// ausencias: un acierto se comprueba al reutilizarlo y no vuelve a recorrer el disco.
const VIGENCIA_US = 30_000_000
let expiraEn = 0

function invalidar(): void {
  originales.clear()
  arteSteam.clear()
  raicesHicolor = null
  raicesTemas = null
  expiraEn = 0
}

function olvidarAusencias(): void {
  for (const cache of [originales, arteSteam]) {
    for (const [nombre, icono] of cache) if (!icono) cache.delete(nombre)
  }
  // Un pack recién instalado añade carpetas.
  raicesHicolor = null
  raicesTemas = null
}

function alCambiarIconos(): void {
  invalidar()
  if (!observadores.size || avisoPendiente !== null) return
  // Una instalación puede emitir varias señales seguidas; se refresca una vez.
  avisoPendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    avisoPendiente = null
    for (const actualizar of [...observadores]) {
      try { actualizar() } catch (error) {
        console.error("[aplicaciones] No se pudieron actualizar los iconos:", error)
      }
    }
    return GLib.SOURCE_REMOVE
  })
}

function obtenerTema(): Gtk.IconTheme | null {
  if (!tema) {
    const pantalla = Gdk.Display.get_default()
    if (pantalla) {
      tema = Gtk.IconTheme.get_for_display(pantalla)
      tema.connect("changed", alCambiarIconos)
      invalidar()
    }
  }
  return tema
}

function iniciarObservacion(): void {
  if (!vigilandoCatalogo) {
    observarCambiosAplicaciones(alCambiarIconos)
    vigilandoCatalogo = true
  }
  obtenerTema()
}

export function observarCambiosIconos(actualizar: () => void): () => void {
  iniciarObservacion()
  observadores.add(actualizar)
  return () => {
    observadores.delete(actualizar)
    if (!observadores.size && avisoPendiente !== null) {
      GLib.source_remove(avisoPendiente)
      avisoPendiente = null
    }
  }
}

export function existeEnTema(nombre: string): boolean {
  return !!nombre && (obtenerTema()?.has_icon(nombre) ?? false)
}

export function nombresIcono(icono: Gio.Icon | null | undefined): string[] {
  return (icono as IconoConDatos | null | undefined)?.get_names?.() ?? []
}

export function archivoIconoUtilizable(icono: Gio.Icon | null): boolean | null {
  const archivo = (icono as IconoConDatos | null)?.get_file?.()
  if (!archivo) return null
  const ruta = archivo.get_path()
  return !!ruta && GLib.file_test(ruta, GLib.FileTest.IS_REGULAR)
}

export function esIconoUtilizable(icono: Gio.Icon | null): boolean {
  if (!icono) return false
  const nombres = nombresIcono(icono)
  if (nombres.length) return nombres.some(existeEnTema)
  return archivoIconoUtilizable(icono) ?? true
}

function directoriosXdg(): string[] {
  return [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()]
    .map((dir) => GLib.build_filenamev([dir, "icons"]))
}

function directoriosFlatpak(): string[] {
  return [
    GLib.build_filenamev([GLib.get_user_data_dir(), "flatpak", "exports", "share", "icons"]),
    "/var/lib/flatpak/exports/share/icons",
  ]
}

/** Sin `pixmaps`: GTK lo incluye, pero guarda imágenes sueltas y no temas. */
function directoriosGtk(): string[] {
  return (obtenerTema()?.get_search_path() ?? [])
    .filter((dir) => GLib.path_get_basename(dir) !== "pixmaps")
}

function obtenerRaicesHicolor(): string[] {
  return raicesHicolor ??= [...new Set([...directoriosXdg(), ...directoriosFlatpak(), ...directoriosGtk()])]
    .map((dir) => GLib.build_filenamev([dir, "hicolor"]))
    .filter((dir) => GLib.file_test(dir, GLib.FileTest.IS_DIR))
}

function obtenerRaicesTemas(): string[] {
  if (raicesTemas) return raicesTemas
  const contenedores = new Set([
    GLib.build_filenamev([GLib.get_home_dir(), ".icons"]),
    ...directoriosXdg(), ...directoriosGtk(), ...directoriosFlatpak(),
  ])
  const activas: string[] = []
  const otras: string[] = []
  const activo = obtenerTema()?.get_theme_name()
  for (const contenedor of contenedores) {
    let directorio: GLib.Dir
    try { directorio = GLib.Dir.open(contenedor, 0) } catch (_) { continue }
    try {
      let nombre: string | null
      while ((nombre = directorio.read_name())) {
        if (nombre === "hicolor") continue
        const ruta = GLib.build_filenamev([contenedor, nombre])
        if (!GLib.file_test(ruta, GLib.FileTest.IS_DIR)) continue
        const raices = nombre === activo ? activas : otras
        raices.push(ruta)
      }
    } finally {
      directorio.close()
    }
  }
  return raicesTemas = [...activas, ...otras]
}

const TAMANOS_HICOLOR = [
  "scalable", "512x512", "256x256", "192x192", "128x128", "96x96", "64x64",
  "48x48", "32x32", "24x24", "22x22", "16x16",
]
const DIRECTORIOS_HICOLOR = TAMANOS_HICOLOR.map((tamano) => `${tamano}/apps`)
const DIRECTORIOS_TEMAS = TAMANOS_HICOLOR
  .flatMap((tamano) => [...new Set([tamano, tamano.split("x")[0]])])
  .flatMap((tamano) => [`${tamano}/apps`, `apps/${tamano}`])

function buscarArchivo(
  nombre: string,
  cache: Map<string, Gio.FileIcon | null>,
  obtenerRaices: () => string[],
  directorios: readonly string[],
  extensiones: readonly string[],
): Gio.FileIcon | null {
  iniciarObservacion()
  const previo = cache.get(nombre)
  if (previo && archivoIconoUtilizable(previo)) return previo
  const ahora = GLib.get_monotonic_time()
  if (ahora >= expiraEn) {
    olvidarAusencias()
    expiraEn = ahora + VIGENCIA_US
  } else if (previo === null) return null

  for (const raiz of obtenerRaices()) {
    for (const directorio of directorios) {
      for (const extension of extensiones) {
        const ruta = GLib.build_filenamev([raiz, directorio, `${nombre}.${extension}`])
        if (!GLib.file_test(ruta, GLib.FileTest.IS_REGULAR)) continue
        const icono = Gio.FileIcon.new(Gio.File.new_for_path(ruta))
        cache.set(nombre, icono)
        return icono
      }
    }
  }
  cache.set(nombre, null)
  return null
}

export function iconoOriginalNombrado(nombre: string): Gio.Icon | null {
  const base = GLib.path_get_basename(nombre).replace(/\.(?:svg|png|xpm)$/i, "")
  return base ? buscarArchivo(base, originales, obtenerRaicesHicolor, DIRECTORIOS_HICOLOR, ["svg", "png", "xpm"]) : null
}

// Solo Steam consulta otros packs. Cambiar el tema de GTK en bucle era costoso (ver multimedia/CLAUDE.md).
export function iconoSteamEnTemasInstalados(nombre: string): Gio.Icon | null {
  return buscarArchivo(nombre, arteSteam, obtenerRaicesTemas, DIRECTORIOS_TEMAS, ["svg", "png"])
}
