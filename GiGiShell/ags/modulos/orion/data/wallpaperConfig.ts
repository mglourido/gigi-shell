// modulos/orion/data/wallpaperConfig.ts
//
// Estado y acciones de la sección "Temas" (RiceSection) de Orion: lista de
// fondos, grupos, franjas horarias, fondo actual y "aleatorio al iniciar".
//
// DOS FICHEROS, DOS DUEÑOS — y la separación no es histórica, es funcional:
//
//   ~/.config/gigishell/wallpaper.json   { randomOnStart, current, currentGroup }
//     ESTADO de lo que hay puesto. `current`/`currentGroup` los escribe
//     `hypr/scripts/wallpaper.sh` cada vez que aplica; AGS solo escribe
//     `randomOnStart` (su toggle). Ambos hacen read-modify-write preservando lo
//     ajeno. Aquí se OBSERVA con un FileMonitor: el planificador puede cambiar el
//     fondo por su cuenta al cruzar una franja, y sin eso la rejilla seguiría
//     resaltando el anterior.
//
//   ~/.config/gigishell/wallpapers.json  { version, franjas, grupos, fondos }
//     CONFIGURACIÓN de franjas y grupos. La escribe solo Orion, y la lee
//     `hypr/scripts/lib/seleccion_fondos.py`, que es quien decide qué fondo
//     toca. Ver `wallpaperSchedule.ts` para el modelo.
//
// ⚠️ LA CONFIG SE ESCRIBE SÍNCRONA, no con el guardado diferido que usa el resto
// del shell. El fichero dejó de ser solo nuestro: en cuanto se edita, la UI
// dispara `wallpaper.sh` para enseñar el resultado, y ese script relee el JSON
// desde otro proceso — con una escritura en vuelo leería la versión anterior y
// el cambio parecería no haber surtido efecto. Es exactamente la razón por la
// que `saveMonitorPref` llama a `saveDisplayConfigNow()` (ver
// `servicios/pantalla/`).

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { createState } from "ags"
import { execAsync } from "ags/process"
import {
  aHora, horaParaTramoNuevo,
  normalizar, entidades, sinRuta, sinFranjasDe, conAjusteDe, normalizarAcentosFondo,
  rutasMovidas, rutasDeConfig, conRutasMovidas, nuevoId, aMinutos, minutosDe, CONFIG_VACIA, FRANJAS_POR_DEFECTO,
  type WallpapersConfig, type Grupo, type Entidad, type Franja,
} from "./wallpaperSchedule"
import { RAIZ_REPO } from "../../../utilidades/rutas"
import {
  listWallpapers, huellasDe, alCambiarFondos, sincronizarVigilancia,
} from "../../../servicios/fondos/carpetasFondos"
import { ACENTOS } from "../../../servicios/fondos/acentoCss"
import { firmaImagen, type GrupoAjustes } from "../../../servicios/fondos/ajustesFondo"
import { avisarSinGuardar, leerObjetoOApartar } from "../../../utilidades/apartarRoto.ts"
import { perderiaAlgo } from "../../notificaciones/estado/saneado.ts"
import { rutaScriptHypr } from "../../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../../utilidades/prioridadNormal"

export { listWallpapers }
const ESTADO_PATH  = `${GLib.get_user_config_dir()}/gigishell/wallpaper.json`
const CONFIG_PATH  = `${GLib.get_user_config_dir()}/gigishell/wallpapers.json`
const WALLPAPER_SH = rutaScriptHypr("wallpaper.sh")


// ── Estado reactivo ───────────────────────────────────────────────────────────
const [randomOnStart,    _setRandomOnStart]    = createState(true)
const [currentWallpaper, _setCurrentWallpaper] = createState("")
const [currentGroup,     _setCurrentGroup]     = createState("")
const [wallpapersConfig, _setWallpapersConfig] = createState<WallpapersConfig>(CONFIG_VACIA)
export { randomOnStart, currentWallpaper, currentGroup, wallpapersConfig }

// ── E/S ───────────────────────────────────────────────────────────────────────
function leerJson(path: string): any {
  try {
    const [ok, content] = GLib.file_get_contents(path)
    if (!ok) return {}
    return JSON.parse(new TextDecoder().decode(content))
  } catch (_) { return {} }
}

function escribirSincrono(path: string, datos: unknown) {
  try {
    const dir = GLib.path_get_dirname(path)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    GLib.file_set_contents(path, JSON.stringify(datos, null, 2))
  } catch (_) { /* un fallo de escritura no debe romper la UI */ }
}

function cargarEstado() {
  // Una aplicación anterior puede publicar mientras ya se está preparando la
  // última selección. La cola relee al terminar, sin deshacer su resaltado/acento.
  if (aplicacionEnCurso !== null) return
  const cfg = leerJson(ESTADO_PATH)
  if (cfg === null || typeof cfg !== "object") return
  if (typeof cfg.randomOnStart === "boolean") _setRandomOnStart(cfg.randomOnStart)
  // Una lectura incompleta no significa que haya desaparecido el fondo real.
  if (typeof cfg.current !== "string" || cfg.current === "") return
  _setCurrentWallpaper(cfg.current)
  _setCurrentGroup(typeof cfg.currentGroup === "string" ? cfg.currentGroup : "")
}

/** Relee `wallpaper.json` ahora. Para quien necesite el fondo REAL en un momento
 * concreto sin fiarse de que el monitor no haya perdido un aviso. */
export function releerEstadoFondo() { cargarEstado() }

function cargarConfig() {
  _setWallpapersConfig(normalizar(leerJson(CONFIG_PATH)))
}

// Escribe `randomOnStart` preservando lo que es de bash (`current`,
// `currentGroup`): el reparto de escritura es lo que evita que uno pise al otro.
function guardarRandomOnStart(on: boolean) {
  const cfg = leerJson(ESTADO_PATH)
  escribirSincrono(ESTADO_PATH, {
    ...cfg,
    randomOnStart: on,
    current:      typeof cfg.current === "string" ? cfg.current : "",
    currentGroup: typeof cfg.currentGroup === "string" ? cfg.currentGroup : "",
  })
}

/** Punto único de guardado de la config: normaliza, publica y escribe ya. */
export function guardarConfig(next: WallpapersConfig) {
  const disco = leerObjetoOApartar(CONFIG_PATH)
  if (!disco) return
  // Lo escrito a mano que `normalizar` descarta se borraría al guardar: ni se guarda ni se aplica.
  if (perderiaAlgo(disco, normalizar(disco))) return avisarSinGuardar(CONFIG_PATH)
  const limpia = normalizar(next)
  _setWallpapersConfig(limpia)
  escribirSincrono(CONFIG_PATH, limpia)
}

function editar(fn: (cfg: WallpapersConfig) => WallpapersConfig) {
  guardarConfig(fn(wallpapersConfig.get()))
}

// ── Reloj de las franjas (solo para PINTAR) ───────────────────────────────────
// Ref-contado y vivo solo mientras alguna vista lo pida: la sección "Temas" está
// cerrada casi todo el tiempo, y un tick perpetuo para refrescar una etiqueta que
// nadie mira es justo lo que se corrigió en Ajustes > Pantalla. Quien aplica los
// cambios de franja es el planificador (`servicios/fondos/planificador.ts`), no
// esto: aquí solo se refrescan chips y atenuados.
const [ahoraFranjas, _setAhoraFranjas] = createState(minutosDe(new Date()))
export { ahoraFranjas }

let relojUsuarios = 0
let relojId = 0

export function adquirirRelojFranjas(): () => void {
  relojUsuarios++
  if (relojId === 0) {
    _setAhoraFranjas(minutosDe(new Date()))
    relojId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, 30, () => {
      _setAhoraFranjas(minutosDe(new Date()))
      return GLib.SOURCE_CONTINUE
    })
  }
  let liberado = false
  return () => {
    if (liberado) return
    liberado = true
    relojUsuarios--
    if (relojUsuarios <= 0 && relojId !== 0) {
      GLib.source_remove(relojId)
      relojId = 0
      relojUsuarios = 0
    }
  }
}

/** Lo que se pinta en la rejilla ahora mismo: grupos + fondos sueltos. */
export function entidadesAhora(): Entidad[] {
  return entidades(wallpapersConfig.get(), listWallpapers(), ahoraFranjas.get())
}

/** La corrección de imagen de un fondo, como firma ("" sin ella). La miniatura y el acento se
 * calculan sobre la imagen ajustada, así que esto entra en sus claves de caché. */
export function firmaImagenDe(path: string): string {
  return firmaImagen(wallpapersConfig.get().fondos[path]?.imagen)
}

// ── Acciones sobre el fondo ───────────────────────────────────────────────────

let argumentosPendientes: string[] | null = null
let aplicacionEnCurso: Promise<void> | null = null

/**
 * Ejecuta una sola aplicación cada vez y, AL TERMINAR, relee el estado.
 *
 * Antes cada clic lanzaba otro proceso: uno antiguo podía terminar el último y
 * publicar su fondo sobre la selección nueva. Si no tenía paleta, se perdía la
 * enfatización aunque el extractor de la selección nueva hubiera ido bien.
 * Solo se retiene la última petición pendiente para no encadenar transiciones y
 * extracciones de fondos que el usuario ya ha descartado. El planificador usa
 * esta misma cola a través de `reevaluar()`.
 *
 * Releer al final cubre también un aviso perdido del FileMonitor. Si ya trajo el
 * fondo correcto, `createState` no notifica el mismo valor ni repite el cálculo.
 */
function ejecutarWallpaper(args: string[]): Promise<void> {
  argumentosPendientes = args
  if (aplicacionEnCurso !== null) return aplicacionEnCurso

  aplicacionEnCurso = Promise.resolve().then(async () => {
    try {
      while (argumentosPendientes !== null) {
        const argumentos = argumentosPendientes
        argumentosPendientes = null
        try {
          await execAsync(prioridadNormal([WALLPAPER_SH, ...argumentos]))
        } catch (error) {
          console.error("[fondos] No se pudo aplicar el fondo:", error)
        }
      }
    } finally {
      aplicacionEnCurso = null
      cargarEstado()
    }
  })
  return aplicacionEnCurso
}

export function setRandomOnStart(on: boolean) {
  _setRandomOnStart(on)
  guardarRandomOnStart(on)
}

/** Aplica un fondo suelto. Deja de haber grupo vigente (lo limpia el script). */
export function applyWallpaper(path: string) {
  _setCurrentWallpaper(path)          // resaltado inmediato
  _setCurrentGroup("")
  ejecutarWallpaper([path])
}

/**
 * Aplica el grupo: la variante la elige el script según la hora, así que aquí no
 * se adelanta ningún resaltado — el FileMonitor de `wallpaper.json` lo trae
 * cuando empieza el cambio: el script guarda el estado antes de la animación
 * «contagio» (~2 s), no cuando el fondo ya está puesto del todo.
 */
export function applyGrupo(gid: string) {
  ejecutarWallpaper(["--grupo", gid])
}

export function applyEntidad(e: Entidad) {
  if (e.tipo === "grupo") applyGrupo(e.grupo.id)
  else applyWallpaper(e.path)
}

export function applyRandom() {
  ejecutarWallpaper(["--random"])
}

/**
 * Relee la franja actual y aplica lo que toque. Se llama tras editar franjas o
 * grupos, para que el efecto de lo que acabas de tocar se vea en el acto en vez
 * de en el próximo límite horario.
 */
export function reevaluar() {
  return ejecutarWallpaper(["--auto"])
}

// ── Acciones sobre las franjas globales ───────────────────────────────────────
export function crearFranjasPorDefecto() {
  editar(cfg => ({ ...cfg, franjas: [...FRANJAS_POR_DEFECTO] }))
}

/** A las 12:00 o, si ya hay una a esa hora, en el hueco más grande. */
export function anadirFranja() {
  editar(cfg => {
    const id = nuevoId("f", cfg.franjas.map(f => f.id))
    const start = cfg.franjas.some(f => f.start === "12:00")
      ? aHora(horaParaTramoNuevo(cfg.franjas.map(f => aMinutos(f.start) ?? 0)))
      : "12:00"
    return { ...cfg, franjas: [...cfg.franjas, { id, nombre: "Nueva franja", start }] }
  })
}

/** Devuelve si se aplicó: una hora que ya usa OTRA franja se rechaza, como en `moverTramo`. */
export function editarFranja(id: string, patch: Partial<Franja>): boolean {
  if (patch.start !== undefined
    && wallpapersConfig.get().franjas.some(f => f.id !== id && f.start === patch.start)) return false
  editar(cfg => ({
    ...cfg,
    franjas: cfg.franjas.map(f => f.id === id ? { ...f, ...patch } : f),
  }))
  return true
}

/**
 * Borrar una franja arrastra las referencias que los fondos le hacían — lo hace
 * `normalizar()` al guardar. Sin esa limpieza un fondo quedaría apto solo "para
 * una franja que ya no existe", o sea fuera de la selección para siempre y sin
 * nada visible que lo explicara.
 */
export function borrarFranja(id: string) {
  editar(cfg => ({ ...cfg, franjas: cfg.franjas.filter(f => f.id !== id) }))
}

export function setFranjasDeFondo(path: string, ids: string[]) {
  editar(cfg => {
    // Marcar TODAS las franjas es lo mismo que no marcar ninguna (apto siempre),
    // y guardarlo como lista completa dejaría el fondo atado a los ids de hoy: al
    // añadir una franja nueva dejaría de ser apto en ella sin que nadie lo pida.
    const todas = ids.length === 0 || ids.length === cfg.franjas.length
    return { ...cfg, fondos: conAjusteDe(cfg.fondos, path, { franjas: todas ? undefined : ids }) }
  })
}

// ── Énfasis de cada fondo (suelto o de un grupo) ──────────────────────────────
// Lo lee `servicios/fondos/acento.ts`, suscrito a `wallpapersConfig`: el fondo
// puesto se repinta en el acto, sin pasar por `wallpaper.sh`.

export function setSinEnfasis(path: string, on: boolean) {
  editar(cfg => ({ ...cfg, fondos: conAjusteDe(cfg.fondos, path, { sinEnfasis: on ? true : undefined }) }))
}

/** Un color propio (`null` = volver al calculado en ese acento). */
export function setAcentoFondo(path: string, indice: number, hex: string | null) {
  editar(cfg => {
    const actuales = cfg.fondos[path]?.acentos ?? []
    const lista = Array.from({ length: ACENTOS }, (_, i) => i === indice ? hex : actuales[i] ?? null)
    return { ...cfg, fondos: conAjusteDe(cfg.fondos, path, { acentos: normalizarAcentosFondo(lista) ?? undefined }) }
  })
}

/**
 * Un ajuste de corrección de imagen o de vídeo. Lo que vuelve al neutro desaparece
 * al normalizar, y con él la copia ajustada deja de usarse.
 */
export function setAjusteFondo(path: string, grupo: GrupoAjustes, clave: string, valor: number) {
  editar(cfg => ({
    ...cfg,
    fondos: conAjusteDe(cfg.fondos, path, { [grupo]: { ...cfg.fondos[path]?.[grupo], [clave]: valor } }),
  }))
}

/** «Restablecer» de un apartado (imagen o vídeo) de la ficha. */
export function restablecerAjustesFondo(path: string, grupo: GrupoAjustes) {
  editar(cfg => ({ ...cfg, fondos: conAjusteDe(cfg.fondos, path, { [grupo]: undefined }) }))
}

/**
 * Tras editar la corrección o los controles de vídeo: si es el fondo PUESTO, se
 * vuelve a preparar y se pone ya (sin transición; un vídeo cambia por IPC, sin
 * reiniciarse). Por la misma cola que el resto: dos refrescos seguidos no se pisan.
 */
export function refrescarSiPuesto(path: string) {
  if (currentWallpaper.get() === path) ejecutarWallpaper(["--refrescar"])
}

/** «Volver a los calculados»: quita los tres colores propios. */
export function quitarAcentosFondo(path: string) {
  editar(cfg => ({ ...cfg, fondos: conAjusteDe(cfg.fondos, path, { acentos: undefined }) }))
}

// ── Acciones sobre los grupos ─────────────────────────────────────────────────

/**
 * Crea un grupo con un fondo dentro, en un único tramo que cubre las 24 h.
 *
 * Ese tramo inicial es lo que hace que un grupo recién creado se comporte
 * exactamente como el fondo suelto que era: sale a todas horas. Repartirlo en
 * tramos es el paso siguiente, y es del usuario.
 */
export function crearGrupo(path: string, nombre?: string): string {
  const cfg = wallpapersConfig.get()
  const id = nuevoId("g", cfg.grupos.map(g => g.id))
  const base = sinRuta(cfg, path)
  guardarConfig({
    ...base,
    grupos: [...base.grupos, {
      id,
      nombre: nombre || GLib.path_get_basename(path).replace(/\.[^.]+$/, ""),
      tramos: [{ start: "00:00", paths: [path] }],
    }],
  })
  return id
}

export function borrarGrupo(gid: string) {
  editar(cfg => ({ ...cfg, grupos: cfg.grupos.filter(g => g.id !== gid) }))
}

export function renombrarGrupo(gid: string, nombre: string) {
  editar(cfg => ({
    ...cfg,
    grupos: cfg.grupos.map(g => g.id === gid ? { ...g, nombre } : g),
  }))
}

function conGrupo(gid: string, fn: (g: Grupo) => Grupo) {
  editar(cfg => ({ ...cfg, grupos: cfg.grupos.map(g => g.id === gid ? fn(g) : g) }))
}

export function anadirTramo(gid: string, start: string) {
  conGrupo(gid, g => g.tramos.some(t => t.start === start)
    ? g
    : { ...g, tramos: [...g.tramos, { start, paths: [] }] })
}

export function borrarTramo(gid: string, start: string) {
  conGrupo(gid, g => ({ ...g, tramos: g.tramos.filter(t => t.start !== start) }))
}

/**
 * Cambia la hora de inicio de un tramo. Devuelve si se aplicó: una hora mal
 * formada o que ya usa OTRO tramo se rechaza (dos tramos a la misma hora dejarían
 * uno inalcanzable, sin ningún error), y quien llama revierte el campo.
 */
export function moverTramo(gid: string, start: string, nuevoStart: string): boolean {
  if (aMinutos(nuevoStart) === null) return false
  const grupo = wallpapersConfig.get().grupos.find(g => g.id === gid)
  if (!grupo?.tramos.some(t => t.start === start)) return false
  if (nuevoStart !== start && grupo.tramos.some(t => t.start === nuevoStart)) return false
  conGrupo(gid, g => ({
    ...g,
    tramos: g.tramos.map(t => t.start === start ? { ...t, start: nuevoStart } : t),
  }))
  return true
}

/**
 * Reparte un grupo recién creado (un solo tramo) en varios: el primer inicio
 * conserva las imágenes que ya había y el resto nacen vacíos, para que el usuario
 * ponga la suya en cada uno. Con más de un tramo no hace nada: sería pisar a mano
 * un horario ya trabajado.
 */
export function repartirTramos(gid: string, inicios: string[]) {
  conGrupo(gid, g => g.tramos.length !== 1 ? g : {
    ...g,
    tramos: inicios.map((start, i) => ({ start, paths: i === 0 ? g.tramos[0].paths : [] })),
  })
}

/**
 * Pone (o quita) una imagen en un tramo del grupo.
 *
 * Una misma imagen puede estar en varios tramos —es válido y a veces es lo que
 * se quiere—, pero dentro de un tramo no se repite. Añadirla al grupo la saca
 * automáticamente de la lista de fondos sueltos: un grupo es UNA entidad, y sus
 * imágenes no pueden competir además por su cuenta.
 */
export function alternarEnTramo(gid: string, start: string, path: string) {
  editar(cfg => {
    const base = { ...cfg, grupos: cfg.grupos.map(g => g.id !== gid ? g : {
      ...g,
      tramos: g.tramos.map(t => t.start !== start ? t : {
        ...t,
        paths: t.paths.includes(path)
          ? t.paths.filter(p => p !== path)
          : [...t.paths, path],
      }),
    }) }
    // La aptitud por franjas globales es de los fondos SUELTOS; dentro de un
    // grupo manda la línea de tiempo del grupo, así que se descarta para no
    // dejar dos reglas contradictorias sobre la misma imagen. El énfasis se queda.
    return { ...base, fondos: sinFranjasDe(base.fondos, path) }
  })
}

/** Saca una imagen del grupo: vuelve a ser un fondo suelto. */
export function sacarDeGrupo(path: string) {
  editar(cfg => sinRuta(cfg, path))
}

// ── Vigilancia de los ficheros ────────────────────────────────────────────────
// El estado lo escribe bash (al arrancar, al pulsar aleatorio, y sobre todo al
// cruzar una franja por su cuenta), así que la rejilla tiene que enterarse sin
// que nadie la toque. La config solo la escribimos aquí, pero se vigila igual por
// si se edita a mano.
function vigilar(path: string, alCambiar: () => void) {
  try {
    const monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.NONE, null)
    let rebote = 0
    monitor.connect("changed", () => {
      if (rebote) GLib.source_remove(rebote)
      rebote = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 200, () => {
        rebote = 0
        alCambiar()
        return GLib.SOURCE_REMOVE
      })
    })
    // Sin retener la referencia, el GC se lleva el monitor y deja de avisar.
    monitores.push(monitor)
  } catch (_) { /* fichero aún inexistente: se leerá al crearse */ }
}
const monitores: Gio.FileMonitor[] = []

// Vigilar ANTES de leer: wallpaper.sh puede publicar el fondo automático
// durante el arranque. Leer primero dejaba un intervalo sin vigilancia y Orion
// conservaba el tema anterior si el script escribía justo dentro de él.
vigilar(ESTADO_PATH, cargarEstado)
vigilar(CONFIG_PATH, cargarConfig)
cargarEstado()
leerObjetoOApartar(CONFIG_PATH)   // solo al arrancar: el vigilante podría pillarlo a medio escribir
cargarConfig()

// ── Fondos que cambian de carpeta ─────────────────────────────────────────────
// Grupos, franjas, ajustes, fondo puesto y lo de «perfil» se guardan por RUTA: sin esto, mover un
// fondo a una subcarpeta lo sacaría de su grupo y borraría sus ajustes sin ningún aviso. Las huellas
// se guardan en disco para reconocer también lo que se mueva con AGS cerrado.
const HUELLAS_PATH = `${GLib.get_user_cache_dir()}/gigishell/fondos-huellas.json`

function seguirMovidos() {
  sincronizarVigilancia()   // antes de listar: lo que llegue entre medias ya avisa
  const antes: Record<string, string> = leerJson(HUELLAS_PATH) ?? {}
  const ahora = huellasDe(listWallpapers())
  const actual = currentWallpaper.get()
  const mapa = rutasMovidas(antes, ahora)
  // Un fondo con ajustes que falta conserva su huella: puede volver más tarde, en otra carpeta.
  const enUso = new Set(rutasDeConfig(wallpapersConfig.get()))
  const huellas = { ...ahora }
  for (const p of Object.keys(antes)) {
    if (!(p in ahora) && !mapa.has(p) && enUso.has(p)) huellas[p] = antes[p]
  }
  const claves = Object.keys(huellas)
  if (claves.length !== Object.keys(antes).length || claves.some(p => huellas[p] !== antes[p])) {
    escribirSincrono(HUELLAS_PATH, huellas)
  }
  if (mapa.size === 0) return

  const cfg = wallpapersConfig.get()
  if (rutasDeConfig(cfg).some(p => mapa.has(p))) guardarConfig(conRutasMovidas(cfg, mapa))
  // Con `wallpaper.sh` en marcha el estado es suyo: escribirá él el fondo que esté poniendo.
  const nueva = mapa.get(actual)
  const estado = leerJson(ESTADO_PATH)
  if (nueva && aplicacionEnCurso === null && estado?.current === actual) {
    escribirSincrono(ESTADO_PATH, { ...estado, current: nueva })
    cargarEstado()
  }
  try {
    execAsync(["python3", `${RAIZ_REPO}/transicion-fondo/perfil.py`, "mover", ...[...mapa].flat()])
      .catch(e => console.error("[fondos] No se pudo trasladar lo de «perfil»:", e))
  } catch (_) { /* sin python3 tampoco hay mapas */ }
}

let reboteMovidos = 0
function programarMovidos() {
  if (reboteMovidos) GLib.source_remove(reboteMovidos)
  // Menos que los 800 ms de la rejilla (RiceSection): cuando se rehace, la config ya está al día.
  reboteMovidos = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 500, () => {
    reboteMovidos = 0
    try { seguirMovidos() } catch (e) { console.error("[fondos] seguirMovidos:", e) }
    return GLib.SOURCE_REMOVE
  })
}
alCambiarFondos(programarMovidos)
programarMovidos()   // lo que se moviera con AGS cerrado
