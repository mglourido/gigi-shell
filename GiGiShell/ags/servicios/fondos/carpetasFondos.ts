// servicios/fondos/carpetasFondos.ts
//
// Qué fondos hay en disco y cuándo cambian. Se miran `Wallpapers/` y la carpeta de vídeos, más UN
// nivel de subcarpetas para poder organizarlos. Las reglas (sin ocultas, sin enlaces a carpetas y
// sin proyectos de Wallpaper Engine, que llevan `project.json` y un preview.gif) son las mismas que
// en `hypr/scripts/lib/formatos_fondo.py` y el respaldo de `wallpaper.sh`: si discrepan, Orion
// enseña fondos que el sorteo no ve.

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { RAIZ_REPO } from "../../utilidades/rutas"
import { EXT_IMAGEN, EXT_VIDEO, DIR_FONDOS_VIDEO } from "./formatosFondo"

const WALLPAPER_DIR = `${RAIZ_REPO}/Wallpapers`

/** Ficheros y subcarpetas válidas de un directorio; ausente o ilegible = nada. */
function leerCarpeta(dir: string): { ficheros: string[]; subcarpetas: string[] } {
  const ficheros: string[] = [], subcarpetas: string[] = []
  try {
    const enumr = Gio.File.new_for_path(dir).enumerate_children(
      "standard::name,standard::type", Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
    let info: Gio.FileInfo | null
    while ((info = enumr.next_file(null)) !== null) {
      const nombre = info.get_name()
      const ruta = `${dir}/${nombre}`
      const tipo = info.get_file_type()
      if (tipo === Gio.FileType.REGULAR
          || (tipo === Gio.FileType.SYMBOLIC_LINK && GLib.file_test(ruta, GLib.FileTest.IS_REGULAR))) {
        ficheros.push(ruta)
      } else if (tipo === Gio.FileType.DIRECTORY && !nombre.startsWith(".")
          && !GLib.file_test(`${ruta}/project.json`, GLib.FileTest.EXISTS)) {
        subcarpetas.push(ruta)
      }
    }
    enumr.close(null)
  } catch (_) { /* carpeta ausente => nada de ella */ }
  return { ficheros, subcarpetas }
}

function listarRaiz(raiz: string, exts: readonly string[]): string[] {
  const { ficheros, subcarpetas } = leerCarpeta(raiz)
  for (const sub of subcarpetas) ficheros.push(...leerCarpeta(sub).ficheros)
  // Por nombre y no por ruta: meter un fondo en una carpeta no lo cambia de sitio en la rejilla.
  const nombre = (p: string) => p.slice(p.lastIndexOf("/") + 1).toLowerCase()
  return ficheros
    .filter(p => exts.some(e => p.toLowerCase().endsWith(e)))
    .sort((a, b) => nombre(a).localeCompare(nombre(b)) || a.localeCompare(b))
}

export function listWallpapers(): string[] {
  return [
    ...listarRaiz(WALLPAPER_DIR, [...EXT_IMAGEN, ...EXT_VIDEO]),
    ...listarRaiz(DIR_FONDOS_VIDEO, EXT_VIDEO),
  ]
}

/** Ruta → tamaño y fecha exacta: lo que identifica a un fondo aunque cambie de sitio. */
export function huellasDe(rutas: string[]): Record<string, string> {
  const huellas: Record<string, string> = {}
  for (const ruta of rutas) {
    try {
      const info = Gio.File.new_for_path(ruta).query_info(
        "standard::size,time::modified,time::modified-usec", Gio.FileQueryInfoFlags.NONE, null)
      huellas[ruta] = [info.get_size(), info.get_attribute_uint64("time::modified"),
        info.get_attribute_uint32("time::modified-usec")].join("|")
    } catch (_) { /* borrado entre el listado y esto */ }
  }
  return huellas
}

// ── Vigilancia ────────────────────────────────────────────────────────────────
// inotify no es recursivo: cada subcarpeta lleva su monitor, y la lista se rehace al cambiar algo.
// El mapa retiene además las referencias (sin ellas el GC se lleva los monitores).
const monitores = new Map<string, Gio.FileMonitor>()
const oyentes = new Set<() => void>()

/** Avisa en CADA evento (una copia grande dispara muchos): el rebote es de quien escucha. */
export function alCambiarFondos(fn: () => void): () => void {
  oyentes.add(fn)
  return () => { oyentes.delete(fn) }
}

/** Ajusta los monitores a las carpetas que hay ahora. */
export function sincronizarVigilancia() {
  // Las raíces siempre: GIO vigila también una que aún no existe y avisa cuando se crea.
  const raices = [WALLPAPER_DIR, DIR_FONDOS_VIDEO]
  const carpetas = new Set([...raices, ...raices.flatMap(r => leerCarpeta(r).subcarpetas)])
  for (const [ruta, monitor] of monitores) {
    if (carpetas.has(ruta)) continue
    monitor.cancel()
    monitores.delete(ruta)
  }
  for (const ruta of carpetas) {
    if (monitores.has(ruta)) continue
    try {
      const m = Gio.File.new_for_path(ruta).monitor_directory(Gio.FileMonitorFlags.NONE, null)
      m.connect("changed", () => { for (const fn of oyentes) fn() })
      monitores.set(ruta, m)
    } catch (_) { /* sin inotify: se verá al reabrir la sección */ }
  }
}
