// E/S de la búsqueda de ficheros de Orion (la lógica pura está en
// `ejecutables.modelo.ts`): el índice de ficheros en disco, y las tres formas de
// abrir algo desde el panel derecho — normal, como root y "mostrar ubicación".
//
// El índice NO se recorre en cada tecla: lo rellena un `find` asíncrono (uno por
// carpeta, en paralelo) cuando la búsqueda lo pide y el índice tiene más de
// `VIGENCIA_MS`. Hay uno por extensión y uno más, sin filtro, para las
// búsquedas SIN extensión (binarios y ficheros que se llamen como lo tecleado). Mientras tanto el handler puntúa contra lo que haya; al
// terminar se avisa a los oyentes (`state.ts` repite la consulta en curso), así
// que la primera búsqueda de la sesión enseña las apps y un instante después
// suben los ficheros encima.

import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { orionRutasEjecutables, orionComandosArchivo } from "../../ajustes/preferences"
import { launchApp } from "./launch"
import { esperarOrionOculto } from "./uninstall"
import { mostrarUbicacion } from "../../../utilidades/mostrarUbicacion"
import {
  comandoEjecutable, comandoComoRoot, expandirCarpeta,
  parsearFind, programaDeExec, limpiarExec, extensionDe, esExtensionEjecutable,
  type FicheroIndexado,
} from "./ejecutables.modelo"

const CASA = GLib.get_home_dir()
const PROFUNDIDAD_USUARIO = 4

function carpetaEspecial(dir: GLib.UserDirectory): { ruta: string; profundidad: number }[] {
  const ruta = GLib.get_user_special_dir(dir)
  if (!ruta || !GLib.path_is_absolute(ruta)) return []
  const absoluta = GLib.canonicalize_filename(ruta, null)
  // Una carpeta XDG desactivada puede resolver a HOME. HOME se escanea a un nivel.
  return absoluta === CASA || absoluta === "/" ? [] : [{ ruta: absoluta, profundidad: PROFUNDIDAD_USUARIO }]
}

/**
 * Nombres históricos de documentos y descargas que algunos equipos conservan
 * junto a la ruta activa de XDG.
 */
const CARPETAS_FIJAS: { ruta: string; profundidad: number }[] = [
  { ruta: "~/Documents", profundidad: PROFUNDIDAD_USUARIO },
  { ruta: "~/Documentos", profundidad: PROFUNDIDAD_USUARIO },
  { ruta: "~/Downloads", profundidad: PROFUNDIDAD_USUARIO },
  { ruta: "~/Descargas", profundidad: PROFUNDIDAD_USUARIO },
]

const VIGENCIA_MS = 30_000
/** Techo de líneas por carpeta: una carpeta con miles de `.png` no puede colgar Orion. */
const MAX_POR_CARPETA = 4000

// Directorios que nunca contienen "un fichero que quiero abrir" y sí miles de
// `.py`/`.sh`/`.png`: entornos virtuales, dependencias, cachés. Los ocultos se
// podan todos (`.*`), salvo la propia carpeta de partida (`-mindepth 1`), para
// que el usuario pueda añadir `~/.local/bin` a propósito.
const PODAR = ["node_modules", "__pycache__", "site-packages", "venv"]

// Carpeta, profundidad y patrón (`*.<ext>`, o `*` sin extensión) van como
// argumentos posicionales: nada de lo que haya escrito el usuario se interpola
// en la línea de shell (la extensión además ya viene validada como
// alfanumérica por `separarConsulta`). `%m` son los permisos: dicen si es
// ejecutable sin un `stat` por fichero. `; true`
// porque un subdirectorio sin permiso hace salir a `find` con 1 y `execAsync`
// tiraría también lo que sí encontró.
const SCRIPT_FIND = [
  `timeout 5 find "$1" -mindepth 1 -maxdepth "$2"`,
  `\\( -name '.*' ${PODAR.map(n => `-o -name ${n}`).join(" ")} \\) -prune -o`,
  `-type f -iname "$3"`,
  `-printf '%T@\\t%m\\t%p\\n' 2>/dev/null | head -n ${MAX_POR_CARPETA}; true`,
].join(" ")

/**
 * Un índice por extensión: buscar `.pdf` no tiene por qué recorrer el disco
 * buscando `.jar`, y cada `find` filtra por una sola extensión en origen.
 * Mientras se teclea ("x.p", "x.pd", "x.pdf") cada paso escanea su extensión;
 * son unos milisegundos por carpeta y caducan a los 30 s.
 */
interface IndiceExtension {
  ficheros: FicheroIndexado[]
  actualizadoEn: number
  escaneando: Promise<void> | null
}
// Clave `""` = el índice sin filtro de extensión.
const indices = new Map<string, IndiceExtension>()
const oyentes = new Set<(ext: string | null) => void>()

/**
 * Se llama con la extensión cuyo índice acaba de cambiar (al terminar un
 * escaneo), o con `null` si fue el índice sin extensión.
 */
export function alActualizarEjecutables(fn: (ext: string | null) => void): () => void {
  oyentes.add(fn)
  return () => oyentes.delete(fn)
}

function carpetasAEscanear(): { ruta: string; profundidad: number }[] {
  const todas = [
    { ruta: "~", profundidad: 1 },
    ...carpetaEspecial(GLib.UserDirectory.DIRECTORY_DOCUMENTS),
    ...carpetaEspecial(GLib.UserDirectory.DIRECTORY_DOWNLOAD),
    ...CARPETAS_FIJAS,
    ...orionRutasEjecutables.get().map(ruta => ({ ruta, profundidad: PROFUNDIDAD_USUARIO })),
  ]
  const vistas = new Set<string>()
  const out: { ruta: string; profundidad: number }[] = []
  for (const c of todas) {
    const abs = expandirCarpeta(c.ruta, CASA)
    if (vistas.has(abs) || !GLib.file_test(abs, GLib.FileTest.IS_DIR)) continue
    vistas.add(abs)
    out.push({ ruta: abs, profundidad: c.profundidad })
  }
  return out
}

function escanear(ext: string | null, idx: IndiceExtension): void {
  const patron = ext === null ? "*" : `*.${ext}`
  idx.escaneando = Promise.all(carpetasAEscanear().map(c =>
    execAsync(["sh", "-c", SCRIPT_FIND, "sh", c.ruta, String(c.profundidad), patron])
      .then(salida => parsearFind(salida, ext))
      .catch(() => [] as FicheroIndexado[]),
  )).then(listas => {
    // Una carpeta del usuario puede estar dentro de otra (p. ej. ~/Descargas/juegos).
    const porRuta = new Map<string, FicheroIndexado>()
    for (const lista of listas) for (const f of lista) porRuta.set(f.ruta, f)
    idx.ficheros = [...porRuta.values()]
    idx.actualizadoEn = Date.now()
  }).finally(() => {
    idx.escaneando = null
    oyentes.forEach(fn => { try { fn(ext) } catch (_) {} })
  })
}

/**
 * Ficheros con extensión `ext` (todos, con `null`) que hay en el índice ahora
 * mismo (síncrono: lo llama el motor de búsqueda en cada tecla). Si está
 * caducado o no existe, lanza un escaneo en segundo plano.
 */
export function ejecutablesIndexados(ext: string | null): FicheroIndexado[] {
  const clave = ext ?? ""
  let idx = indices.get(clave)
  if (!idx) {
    idx = { ficheros: [], actualizadoEn: 0, escaneando: null }
    indices.set(clave, idx)
  }
  if (!idx.escaneando && Date.now() - idx.actualizadoEn > VIGENCIA_MS) escanear(ext, idx)
  return idx.ficheros
}

// Cambiar las carpetas en Ajustes hace caducar todos los índices: la próxima
// búsqueda con extensión ya escanea la lista nueva.
orionRutasEjecutables.subscribe(() => { for (const idx of indices.values()) idx.actualizadoEn = 0 })

function esEjecutable(ruta: string): boolean {
  return GLib.file_test(ruta, GLib.FileTest.IS_EXECUTABLE)
}

/** Línea de shell para abrir un ejecutable del índice. */
export function comandoDe(ruta: string): string {
  return comandoEjecutable(ruta, esEjecutable(ruta), orionComandosArchivo.get())
}

/**
 * El fichero se EJECUTA (es uno de los cuatro ejecutables, un binario sin
 * extensión con el bit puesto, o el usuario le ha puesto un comando a su
 * extensión) en vez de abrirse con su app: es lo que decide si la ficha ofrece
 * "Ejecutar como root".
 */
export function seEjecuta(ruta: string): boolean {
  const ext = extensionDe(ruta)
  if (ext === null) return esEjecutable(ruta)
  return esExtensionEjecutable(ext) || orionComandosArchivo.get().some(r => r.ext === ext)
}

/**
 * Abre un fichero del índice: un ejecutable con su intérprete y cualquier otro
 * con su app predeterminada (`xdg-open`). Anclado al escritorio actual.
 */
export function lanzarEjecutable(ruta: string): void {
  const cmd = comandoDe(ruta)
  if (cmd) launchApp(cmd)
}

/**
 * Ejecuta `linea` como root tras el diálogo de contraseña de polkit.
 *
 * Igual que desinstalar, hay que esperar a que Orion DESAPAREZCA antes de
 * lanzar: es una layer OVERLAY y el diálogo, una ventana normal, saldría debajo
 * (ver `esperarOrionOculto`). Quien llama ya ha hecho `hidePanel()`.
 */
export async function lanzarComoRoot(linea: string): Promise<void> {
  const cmd = linea.trim()
  if (!cmd) return
  await esperarOrionOculto()
  launchApp(comandoComoRoot(cmd, {
    DISPLAY: GLib.getenv("DISPLAY"),
    WAYLAND_DISPLAY: GLib.getenv("WAYLAND_DISPLAY"),
    XDG_RUNTIME_DIR: GLib.getenv("XDG_RUNTIME_DIR"),
    XAUTHORITY: GLib.getenv("XAUTHORITY"),
  }))
}

/** Línea para ejecutar como root una app de `.desktop` (su `Exec` sin `%u`…). */
export function execDeApp(execRaw: string): string {
  return limpiarExec(execRaw)
}

/**
 * Fichero que hay que señalar en "Mostrar ubicación" para una app: su binario
 * real si el `Exec` lo dice, y si es un envoltorio (Flatpak, Steam, `env`…) o
 * el binario no está en el `PATH`, el propio `.desktop`.
 */
export function ubicacionDeApp(execRaw: string, desktopFile: string): string | null {
  const prog = programaDeExec(execRaw)
  if (prog) {
    const ruta = prog.startsWith("/") ? prog : GLib.find_program_in_path(prog)
    if (ruta && GLib.file_test(ruta, GLib.FileTest.EXISTS)) return ruta
  }
  return desktopFile && GLib.file_test(desktopFile, GLib.FileTest.EXISTS) ? desktopFile : null
}

/**
 * "Mostrar ubicación" de la ficha: el gestor de archivos con `ruta`
 * seleccionada (`utilidades/mostrarUbicacion.ts`, compartido con la acción
 * «Abrir ubicación» de las notificaciones). Sin ruta, lo único propio de Orion:
 * avisar de que la app no dice dónde está.
 */
export function mostrarUbicacionFicha(ruta: string | null): void {
  if (!ruta) {
    execAsync([
      "notify-send", "-a", "Orion", "-u", "low",
      "No se encontró la ubicación", "Esta app no indica dónde está instalada.",
    ]).catch(() => {})
    return
  }
  mostrarUbicacion(ruta)
}
