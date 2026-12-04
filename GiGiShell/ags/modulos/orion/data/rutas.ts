// E/S del explorador de rutas de Orion (la lógica pura está en
// `rutas.modelo.ts`): listar una carpeta, entrar en ella desde el buscador,
// abrirla en el gestor de archivos, renombrar y mover a la papelera.
//
// El listado es ASÍNCRONO (`enumerate_children_async`) y se cachea por carpeta:
// el handler de búsqueda corre síncrono en cada tecla, así que puntúa contra lo
// que haya y, si la carpeta no está o caducó, pide un listado en segundo plano.
// Al terminar se avisa a los oyentes (`state.ts` repite la consulta en curso)
// **solo si el contenido cambió**: repetir la consulta reabre la ficha del
// primer resultado, y un reescaneo idéntico no debe pisar la que el usuario
// tenga abierta.
//
// No hay lista de carpetas permitidas: se lista cualquier ruta que el usuario
// pueda leer. La que no puede (necesita root) queda como `sin-permiso` y el
// buscador lo dice en vez de quedarse vacío.

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { execAsync } from "ags/process"
import { launchApp } from "./launch"
import { citar } from "./ejecutables.modelo"
import { carpetaPadre, rutaParaBuscador, type EntradaCarpeta } from "./rutas.modelo"

export type EstadoListado =
  | { estado: "cargando" }
  | { estado: "ok"; entradas: EntradaCarpeta[]; truncado: boolean }
  | { estado: "sin-permiso" }
  | { estado: "no-existe" }
  | { estado: "error"; mensaje: string }

interface Cache {
  resultado: EstadoListado
  actualizadoEn: number
  firma: string
  escaneando: boolean
}

/** Lo bastante corto para ver un fichero recién creado al volver a teclear. */
const VIGENCIA_MS = 2000
/** Techo por carpeta: `/nix/store` o una carpeta de miles de fotos no pueden colgar Orion. */
const MAX_ENTRADAS = 5000
const LOTE = 200
/** Carpetas recordadas: el usuario navega por unas pocas; las viejas se olvidan. */
const MAX_CARPETAS_CACHE = 32
const ATRIBUTOS = "standard::name,standard::type,unix::mode,time::modified"

const cache = new Map<string, Cache>()
const oyentes = new Set<(carpeta: string) => void>()

export function alActualizarRutas(fn: (carpeta: string) => void): () => void {
  oyentes.add(fn)
  return () => oyentes.delete(fn)
}

function avisar(carpeta: string): void {
  oyentes.forEach(fn => { try { fn(carpeta) } catch (_) {} })
}

function firmaDe(r: EstadoListado): string {
  if (r.estado !== "ok") return r.estado
  return r.entradas.map(e => `${e.nombre}\0${e.carpeta ? 1 : 0}`).sort().join("\n")
}

function traducirError(e: unknown): EstadoListado {
  if (e instanceof GLib.Error) {
    if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.PERMISSION_DENIED)) return { estado: "sin-permiso" }
    if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)
      || e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_DIRECTORY)) return { estado: "no-existe" }
    return { estado: "error", mensaje: e.message }
  }
  return { estado: "error", mensaje: String(e) }
}

function abrirEnumerador(dir: Gio.File): Promise<Gio.FileEnumerator> {
  return new Promise((resolver, rechazar) => {
    dir.enumerate_children_async(
      ATRIBUTOS, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null,
      (_d, res) => { try { resolver(dir.enumerate_children_finish(res)) } catch (e) { rechazar(e) } },
    )
  })
}

function siguienteLote(en: Gio.FileEnumerator): Promise<Gio.FileInfo[]> {
  return new Promise((resolver, rechazar) => {
    en.next_files_async(LOTE, GLib.PRIORITY_DEFAULT, null,
      (_e, res) => { try { resolver(en.next_files_finish(res)) } catch (e) { rechazar(e) } })
  })
}

async function leerCarpeta(carpeta: string): Promise<EstadoListado> {
  let en: Gio.FileEnumerator | null = null
  try {
    en = await abrirEnumerador(Gio.File.new_for_path(carpeta))
    const entradas: EntradaCarpeta[] = []
    let truncado = false
    for (;;) {
      const lote = await siguienteLote(en)
      if (lote.length === 0) break
      for (const info of lote) {
        if (entradas.length >= MAX_ENTRADAS) { truncado = true; break }
        const modo = info.get_attribute_uint32("unix::mode")
        entradas.push({
          nombre: info.get_name(),
          carpeta: info.get_file_type() === Gio.FileType.DIRECTORY,
          ejecutable: (modo & 0o111) !== 0,
          mtime: Number(info.get_attribute_uint64("time::modified")),
        })
      }
      if (truncado) break
    }
    return { estado: "ok", entradas, truncado }
  } catch (e) {
    return traducirError(e)
  } finally {
    try { en?.close(null) } catch (_) {}
  }
}

function escanear(carpeta: string, c: Cache): void {
  c.escaneando = true
  leerCarpeta(carpeta).then(resultado => {
    c.resultado = resultado
    c.actualizadoEn = Date.now()
    c.escaneando = false
    const firma = firmaDe(resultado)
    if (firma === c.firma) return
    c.firma = firma
    avisar(carpeta)
  })
}

/**
 * Contenido de `carpeta` tal como está en la caché ahora mismo (síncrono: lo
 * llama el motor en cada tecla). Si falta o caducó, pide un listado nuevo.
 */
export function listarCarpeta(carpeta: string): EstadoListado {
  let c = cache.get(carpeta)
  if (!c) {
    if (cache.size >= MAX_CARPETAS_CACHE) {
      const masVieja = cache.keys().next().value
      if (masVieja !== undefined) cache.delete(masVieja)
    }
    c = { resultado: { estado: "cargando" }, actualizadoEn: 0, firma: "cargando", escaneando: false }
    cache.set(carpeta, c)
  }
  if (!c.escaneando && Date.now() - c.actualizadoEn > VIGENCIA_MS) escanear(carpeta, c)
  return c.resultado
}

/** Olvida lo que se sabe de estas carpetas: tras renombrar o borrar dentro de ellas. */
export function invalidarCarpetas(...carpetas: string[]): void {
  for (const c of carpetas) cache.delete(c)
}

// ── Escribir en el buscador ──────────────────────────────────────────────────
//
// «Abrir» una carpeta es poner su ruta en el buscador de Orion. El buscador
// (`components/shell/SearchBar.tsx`) se registra aquí para no tener que
// importarlo desde el motor de búsqueda ni desde `state.ts`, que crearía un
// ciclo de imports.

interface Buscador { leer(): string; escribir(texto: string): void }
let buscador: Buscador | null = null

export function registrarBuscador(b: Buscador): void { buscador = b }

/** Entra en `carpeta`: escribe su ruta (con `/` final) en el buscador. */
export function entrarEnCarpeta(carpeta: string): void {
  if (!buscador) return
  const conTilde = buscador.leer().trimStart().startsWith("~")
  buscador.escribir(rutaParaBuscador(carpeta, GLib.get_home_dir(), conTilde))
}

// ── Acciones sobre una ruta ──────────────────────────────────────────────────

export function avisarError(titulo: string, detalle: string): void {
  execAsync(["notify-send", "-a", "Orion", "-u", "normal", titulo, detalle]).catch(() => {})
}

/**
 * Abre la carpeta en el gestor de archivos predeterminado (`xdg-open` sobre un
 * directorio respeta Ajustes > Apps predeterminadas > Carpetas). Por
 * `launchApp`, así que la ventana nace en el escritorio actual.
 */
export function abrirEnExplorador(carpeta: string): void {
  launchApp(`xdg-open ${citar(carpeta)}`)
}

/**
 * Renombra `ruta` a `nombre` dentro de su misma carpeta y devuelve la ruta
 * nueva. **Nunca pisa nada**: se comprueba antes y además `move` sin
 * `OVERWRITE` falla si el destino existe — un `rename()` a pelo sobrescribiría
 * un fichero en silencio. `NOFOLLOW_SYMLINKS`: se renombra el enlace, no su
 * destino.
 */
export function renombrarRuta(ruta: string, nombre: string): string {
  const origen = Gio.File.new_for_path(ruta)
  const destino = Gio.File.new_for_path(carpetaPadre(ruta)).get_child(nombre)
  const nueva = destino.get_path() ?? ""
  if (destino.query_exists(null)) throw new Error(`Ya existe «${nombre}» en esa carpeta.`)
  origen.move(destino, Gio.FileCopyFlags.NOFOLLOW_SYMLINKS, null, null)
  invalidarCarpetas(carpetaPadre(ruta), ruta)
  return nueva
}

/** Mueve `ruta` a la papelera (recuperable desde el gestor de archivos). */
export function moverAPapelera(ruta: string): Promise<void> {
  const f = Gio.File.new_for_path(ruta)
  return new Promise((resolver, rechazar) => {
    f.trash_async(GLib.PRIORITY_DEFAULT, null, (_f, res) => {
      try {
        f.trash_finish(res)
        invalidarCarpetas(carpetaPadre(ruta), ruta)
        resolver()
      } catch (e) {
        rechazar(e)
      }
    })
  })
}

/**
 * Qué deja hacer el sistema con `ruta`: lo calcula GIO con los permisos de la
 * carpeta que la contiene, y `can-trash` es falso además donde no hay papelera
 * (un sistema de ficheros sin ella). Ofrecer la acción y que luego falle sería
 * peor que no ofrecerla. La raíz y la carpeta de casa nunca se tocan. Un único
 * `stat`, al abrir la ficha.
 */
export function permisosDe(ruta: string): { renombrar: boolean; papelera: boolean } {
  if (ruta === "/" || ruta === GLib.get_home_dir()) return { renombrar: false, papelera: false }
  try {
    const info = Gio.File.new_for_path(ruta).query_info(
      "access::can-rename,access::can-trash", Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null,
    )
    return {
      renombrar: info.get_attribute_boolean("access::can-rename"),
      papelera: info.get_attribute_boolean("access::can-trash"),
    }
  } catch (_) {
    return { renombrar: false, papelera: false }
  }
}
