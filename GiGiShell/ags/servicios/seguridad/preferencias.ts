// servicios/seguridad/preferencias.ts
//
// Preferencias de la sección "Protección" del panel de ajustes general
// (modulos/ajustes/SettingsPanel.tsx). Cada clave activa/desactiva un tipo de evento que
// vigila gigishell-eventd (eventd/).
//
// El daemon relee este archivo en caliente (revisa su mtime como mucho una vez por
// segundo, `Config` en eventd/src/sistema.rs): un cambio surte efecto sin relanzar nada.
//
// Se persiste en su PROPIO archivo ~/.config/gigishell/security.json para no
// mezclarlo con las preferencias de personalización (preferences.json).

import GLib from "gi://GLib"
import { createState } from "ags"
import { leerObjetoOApartar } from "../../utilidades/apartarRoto"
import textos from "../../textos/ajustes/seguridad.json" with { type: "json" }

const SEC_PATH = `${GLib.get_user_config_dir()}/gigishell/security.json`

export type SecurityKey =
  | "oomKiller" | "kernelPanic" | "hungTask" | "hwErrors" | "kernelModules"
  | "cpuThrottling" | "diskError" | "diskHealth" | "gpuError"
  | "serviceFailure" | "serviceHealth" | "sudoAuth" | "privEsc" | "ssh"
  | "appCrash" | "fileIntegrity" | "downloadScan" | "sandboxLaunch"

// Orden + metadatos de UI. El orden aquí es el orden en el que se pintan las
// filas. Todos por defecto ON = comportamiento actual del monitor.
const eventos = textos.eventos
export const SECURITY_ITEMS: { key: SecurityKey; label: string; hint: string }[] = [
  { key: "oomKiller",      label: eventos.memoriaAgotada.titulo,       hint: eventos.memoriaAgotada.descripcion },
  { key: "kernelPanic",    label: eventos.panicoKernel.titulo,         hint: eventos.panicoKernel.descripcion },
  { key: "hungTask",       label: eventos.procesosColgados.titulo,     hint: eventos.procesosColgados.descripcion },
  { key: "hwErrors",       label: eventos.erroresHardware.titulo,      hint: eventos.erroresHardware.descripcion },
  { key: "kernelModules",  label: eventos.modulosKernel.titulo,        hint: eventos.modulosKernel.descripcion },
  { key: "cpuThrottling",  label: eventos.limitacionCpu.titulo,        hint: eventos.limitacionCpu.descripcion },
  { key: "diskError",      label: eventos.erroresDisco.titulo,         hint: eventos.erroresDisco.descripcion },
  { key: "diskHealth",     label: eventos.saludDisco.titulo,           hint: eventos.saludDisco.descripcion },
  { key: "gpuError",       label: eventos.erroresGpu.titulo,           hint: eventos.erroresGpu.descripcion },
  { key: "serviceFailure", label: eventos.serviciosFallidos.titulo,    hint: eventos.serviciosFallidos.descripcion },
  { key: "serviceHealth",  label: eventos.saludServicios.titulo,       hint: eventos.saludServicios.descripcion },
  { key: "sudoAuth",       label: eventos.fallosSudo.titulo,           hint: eventos.fallosSudo.descripcion },
  { key: "privEsc",        label: eventos.escaladaPrivilegios.titulo,  hint: eventos.escaladaPrivilegios.descripcion },
  { key: "ssh",            label: eventos.sesionesSsh.titulo,          hint: eventos.sesionesSsh.descripcion },
  { key: "appCrash",       label: eventos.fallosAplicaciones.titulo,   hint: eventos.fallosAplicaciones.descripcion },
  { key: "fileIntegrity",  label: eventos.integridadArchivos.titulo,   hint: eventos.integridadArchivos.descripcion },
  { key: "downloadScan",   label: eventos.escaneoDescargas.titulo,     hint: eventos.escaneoDescargas.descripcion },
  { key: "sandboxLaunch",  label: eventos.lanzadorAislado.titulo,      hint: eventos.lanzadorAislado.descripcion },
]

const KEYS: SecurityKey[] = SECURITY_ITEMS.map((i) => i.key)

// Estado reactivo por clave (default = true = todo activado).
const states = {} as Record<SecurityKey, ReturnType<typeof createState<boolean>>>
for (const k of KEYS) states[k] = createState(true)

// ── Escáner de descargas: recursos y pausas ─────────────────────────────────
// Prefs heterogéneas (3 pausas + un número de GB) que se pintan en su PROPIA
// pestaña Descargas de SecuritySection, no en la lista de eventos de arriba. A
// DIFERENCIA de los toggles de eventos, gigishell-eventd relee estas
// EN CADA BARRIDO: cambiarlas surte efecto sin reiniciar.
export type DlPauseKey = "dlPauseInPowerSave" | "dlPauseOnBattery" | "dlPauseWhileGaming"

const pausasDescargas = textos.recursosDescargas.pausas
export const DL_PAUSE_ITEMS: { key: DlPauseKey; label: string; hint: string }[] = [
  { key: "dlPauseInPowerSave", label: pausasDescargas.modoAhorro.titulo,    hint: pausasDescargas.modoAhorro.descripcion },
  { key: "dlPauseOnBattery",   label: pausasDescargas.conBateria.titulo,    hint: pausasDescargas.conBateria.descripcion },
  { key: "dlPauseWhileGaming", label: pausasDescargas.mientrasJuego.titulo, hint: pausasDescargas.mientrasJuego.descripcion },
]
const DL_PAUSE_KEYS = DL_PAUSE_ITEMS.map((i) => i.key)

// Defaults POR CLAVE, no uno común, porque no significan lo mismo.
//
// `dlPauseWhileGaming` viene ACTIVADA: es la mitad más cara del "modo juego"
// (clamscan recarga ~200 MB de firmas POR invocación, y el barrido además hashea),
// justo el pico de E/S y CPU que arruina una partida. Lo aplazado no se pierde: el
// barrido se reanuda al cerrar el juego. Va en la misma dirección que el gate
// compartido de hypr/scripts/lib/gaming-gate.sh, que congela el resto del sondeo
// prescindible — sin él, activar la congelación dejaba fuera precisamente al
// consumidor más caro de todos.
//
// `dlPauseInPowerSave` también: el ahorro congela el mismo sondeo caro que el juego.
// `dlPauseOnBattery` sigue en false: pausar siempre que se desenchufa sacrifica
// seguridad por autonomía, y esa es una decisión que debe tomar el usuario.
const DL_PAUSE_DEFAULTS: Record<DlPauseKey, boolean> = {
  dlPauseInPowerSave: true,
  dlPauseOnBattery: false,
  dlPauseWhileGaming: true,
}
const dlPauseStates = {} as Record<DlPauseKey, ReturnType<typeof createState<boolean>>>
for (const k of DL_PAUSE_KEYS) dlPauseStates[k] = createState(DL_PAUSE_DEFAULTS[k])

// ── Firmas de ClamAV: actualizar al iniciar sesión ──────────────────────────
// UN BOOLEANO, y **ningún temporizador**. Antes esta fila encendía y apagaba
// `clamav-freshclam.service`: el estado vivía en systemd y la actualización ocurría POR
// PERIODO, corriera o no falta, también con el equipo sin hacer nada. Ahora el estado es
// del usuario y vive aquí, y quien actualiza es `hypr/scripts/actualizar-firmas.sh --auto`
// **una sola vez, al arrancar Hyprland** (`gigishell/autostart.lua`), y solo si la base falta
// o pasa de un día. Durante la sesión no hay reloj, ni servicio, ni reintentos por barrido:
// si un análisis se queda sin motor, los escáneres ofrecen un botón y decide el usuario.
// En el arranque no se notifica nada — el interruptor promete que se hace solo.
//
// Lo lee desde bash `lib/firmas.sh` con jq, comprobando `has()` en vez de `//` — ver el
// comentario de `dlPauseWhileGaming`, mismo tropiezo. Por defecto ACTIVADO: sin base de
// firmas el escáner de descargas no da NADA por analizado, así que el fallo seguro es
// actualizar.
const CLAMAV_AUTO_DEFAULT = true
const [clamavAutoUpdateState, _setClamavAutoUpdatePref] = createState(CLAMAV_AUTO_DEFAULT)
/** Estado reactivo de "actualizar las firmas de ClamAV al iniciar sesión" (para binds en JSX). */
export const clamavAutoUpdatePref = clamavAutoUpdateState

// Peso máximo de lo automático, además de los 5 minutos por archivo que pone el daemon. 8 GB es
// lo que cabe en ellos a la mejor velocidad medida. El valor por defecto era 1 y `save()` lo
// guardaba con cualquier otro cambio, así que un 1 solo es una elección con `dlMaxScanElegido`
// (el daemon aplica la misma regla: `ajustes_de` en eventd/src/descargas.rs).
const DL_MAX_GB_DEFAULT = 8
let dlMaxScanElegido = false
const [dlMaxScanGBState, _setDlMaxScanGB] = createState(DL_MAX_GB_DEFAULT)
/** Estado reactivo del tope de tamaño en GB (para binds en JSX). */
export const dlMaxScanGB = dlMaxScanGBState

// ── Reintentos de lo que el antivirus no pudo analizar ──────────────────────
// Un fichero ilegible (o con el que el motor falla) se reintenta hasta `dlMaxRetries` veces
// tras el primer fallo; agotados, gigishell-eventd lo marca en su índice (no por hash: si
// cambia, se vuelve a analizar), libera su contador y, con `dlNotifyUnscanned`, avisa con
// el botón «Volver a analizar». El interruptor y el número son independientes a propósito:
// apagar los reintentos no pierde el número elegido. Por defecto 1 reintento y con aviso.
const DL_RETRIES_DEFAULT = 1
const [dlRetryEnabledState, _setDlRetryEnabled] = createState(true)
const [dlMaxRetriesState, _setDlMaxRetries] = createState(DL_RETRIES_DEFAULT)
const [dlNotifyUnscannedState, _setDlNotifyUnscanned] = createState(true)
/** Estados reactivos de los reintentos (para binds en JSX). */
export const dlRetryEnabled = dlRetryEnabledState
export const dlMaxRetries = dlMaxRetriesState
export const dlNotifyUnscanned = dlNotifyUnscannedState

// ── RAM mínima del antivirus ────────────────────────────────────────────────
// Cada `clamscan` carga la base de firmas entera: ~970 MB de pico (medido, ClamAV 1.5.4).
// Con menos de 1,5 GB de RAM TOTAL no se deja activar el escáner automático: robaría casi
// toda la memoria al resto del escritorio. El daemon aplica lo mismo por su cuenta
// (`RAM_MINIMA` en eventd/src/descargas.rs) y además aplaza el análisis mientras haya menos
// de 1,5 GB DISPONIBLES. Se lee una vez: la RAM instalada no cambia en una sesión.
export const RAM_MINIMA_ANTIVIRUS_BYTES = 1536 * 1024 * 1024

function ramTotalBytes(): number | null {
  try {
    const [ok, contenido] = GLib.file_get_contents("/proc/meminfo")
    if (!ok) return null
    const m = /^MemTotal:\s+(\d+)\s+kB/m.exec(new TextDecoder().decode(contenido))
    return m ? Number(m[1]) * 1024 : null
  } catch (_) {
    return null
  }
}
// Ilegible → se permite (fail-open): un /proc raro no debe dejar el antivirus inactivable.
const ramTotal = ramTotalBytes()
export const ramSuficienteAntivirus = ramTotal === null || ramTotal >= RAM_MINIMA_ANTIVIRUS_BYTES

// ── Enlazar descargas simultáneas ───────────────────────────────────────────
// Con otra descarga en curso, lo ya listo la espera (hasta 45 s, revisando cada 15 s; el
// fin de la descarga despierta al daemon por inotify) para compartir un solo clamscan:
// cada uno carga la base entera (~1 GB de RAM, ~5 s de CPU). Activado por defecto.
const [dlLinkDownloadsState, _setDlLinkDownloads] = createState(true)
export const dlLinkDownloads = dlLinkDownloadsState

// ── Tandas y ahorro de los forzados ─────────────────────────────────────────
// `avTandasZip`: los ZIP de más de 1 GB (ya abiertos) se descomprimen y analizan de 1 GB en 1 GB;
// de una pieza la RAM de clamscan crece con el tamaño, y no admite más de 2 GB.
// `avAhorroForzados`: los análisis pedidos a mano respetan también las pausas de los automáticos.
// El daemon lo relee cada segundo mientras analiza, así que surte efecto en el acto.
const [avTandasZipState, _setAvTandasZip] = createState(true)
const [avAhorroForzadosState, _setAvAhorroForzados] = createState(true)
export const avTandasZip = avTandasZipState
export const avAhorroForzados = avAhorroForzadosState

// ── Carga inicial ─────────────────────────────────────────────────────────────
function load() {
  try {
    const saved = leerObjetoOApartar(SEC_PATH)
    if (!saved) return
    for (const k of KEYS) {
      if (typeof saved[k] === "boolean") states[k][1](saved[k])
    }
    for (const k of DL_PAUSE_KEYS) {
      if (typeof saved[k] === "boolean") dlPauseStates[k][1](saved[k])
    }
    dlMaxScanElegido = saved.dlMaxScanElegido === true
    if (typeof saved.dlMaxScanGB === "number" && saved.dlMaxScanGB > 0 && (saved.dlMaxScanGB !== 1 || dlMaxScanElegido)) {
      _setDlMaxScanGB(saved.dlMaxScanGB)
    }
    if (typeof saved.avTandasZip === "boolean") _setAvTandasZip(saved.avTandasZip)
    if (typeof saved.avAhorroForzados === "boolean") _setAvAhorroForzados(saved.avAhorroForzados)
    if (typeof saved.clamavAutoUpdate === "boolean") _setClamavAutoUpdatePref(saved.clamavAutoUpdate)
    if (typeof saved.dlRetryEnabled === "boolean") _setDlRetryEnabled(saved.dlRetryEnabled)
    if (typeof saved.dlMaxRetries === "number" && Number.isInteger(saved.dlMaxRetries) && saved.dlMaxRetries >= 0) _setDlMaxRetries(saved.dlMaxRetries)
    if (typeof saved.dlNotifyUnscanned === "boolean") _setDlNotifyUnscanned(saved.dlNotifyUnscanned)
    if (typeof saved.dlLinkDownloads === "boolean") _setDlLinkDownloads(saved.dlLinkDownloads)
  } catch (_) { /* ausente o corrupto → nos quedamos con los defaults (todo ON) */ }
}

// ── Persistencia ──────────────────────────────────────────────────────────────
function save() {
  try {
    const dir = GLib.path_get_dirname(SEC_PATH)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    const config: Record<string, boolean | number> = {}
    for (const k of KEYS) config[k] = states[k][0].get()
    for (const k of DL_PAUSE_KEYS) config[k] = dlPauseStates[k][0].get()
    config.dlMaxScanGB = dlMaxScanGBState.get()
    config.dlMaxScanElegido = dlMaxScanElegido
    config.avTandasZip = avTandasZipState.get()
    config.avAhorroForzados = avAhorroForzadosState.get()
    config.clamavAutoUpdate = clamavAutoUpdateState.get()
    config.dlRetryEnabled = dlRetryEnabledState.get()
    config.dlMaxRetries = dlMaxRetriesState.get()
    config.dlNotifyUnscanned = dlNotifyUnscannedState.get()
    config.dlLinkDownloads = dlLinkDownloadsState.get()
    const anterior = leerObjetoOApartar(SEC_PATH)
    if (anterior) GLib.file_set_contents(SEC_PATH, JSON.stringify({ ...anterior, ...config }, null, 2))
  } catch (_) { /* un fallo de escritura no debe romper la UI */ }
}

// ── API pública ───────────────────────────────────────────────────────────────
/** Estado reactivo de una categoría (para binds en JSX). */
export function securityEnabled(k: SecurityKey) {
  return states[k][0]
}
/** Muta el estado de una categoría y persiste. */
export function setSecurityEnabled(k: SecurityKey, on: boolean) {
  states[k][1](on)
  save()
}

// ── API de pausas / tope del escáner de descargas ──────────────────────────
/** Estado reactivo de una pausa (para binds en JSX). */
export function dlPauseEnabled(k: DlPauseKey) {
  return dlPauseStates[k][0]
}
/** Muta una pausa y persiste. */
export function setDlPauseEnabled(k: DlPauseKey, on: boolean) {
  dlPauseStates[k][1](on)
  save()
}
/**
 * Enciende o apaga "actualizar las firmas al iniciar sesión" y persiste. Solo escribe el
 * booleano: lo lee el script del autostart en el PRÓXIMO arranque, así que aquí no se lanza nada
 * ni se programa nada. Quien quiera actualizar AHORA usa el botón de la tarjeta (servicios/
 * seguridad/clamav.ts → `updateClamavDb`).
 */
export function setClamavAutoUpdatePref(on: boolean) {
  _setClamavAutoUpdatePref(on)
  save()
}

/** Fija el tope de tamaño en GB (>0) y persiste; ignora valores inválidos. */
export function setDlMaxScanGB(v: number) {
  const n = Number.isFinite(v) && v > 0 ? v : DL_MAX_GB_DEFAULT
  dlMaxScanElegido = true
  _setDlMaxScanGB(n)
  save()
}

/** Activa o desactiva los reintentos y persiste (el número elegido se conserva). */
export function setDlRetryEnabled(on: boolean) {
  _setDlRetryEnabled(on)
  save()
}

/** Fija el máximo de reintentos (entero ≥ 0; 0 = sin reintentos) y persiste; ignora valores inválidos. */
export function setDlMaxRetries(v: number) {
  if (!Number.isInteger(v) || v < 0) return
  _setDlMaxRetries(v)
  save()
}

/** Activa o desactiva el aviso de archivos que se quedaron sin analizar y persiste. */
export function setDlNotifyUnscanned(on: boolean) {
  _setDlNotifyUnscanned(on)
  save()
}
/** Enciende o apaga el análisis por tandas de los ZIP grandes y persiste. */
export function setAvTandasZip(on: boolean) {
  _setAvTandasZip(on)
  save()
}
/** Decide si los análisis forzados respetan las pausas de los automáticos y persiste. */
export function setAvAhorroForzados(on: boolean) {
  _setAvAhorroForzados(on)
  save()
}
/** Enciende o apaga el enlace de descargas simultáneas y persiste. */
export function setDlLinkDownloads(on: boolean) {
  _setDlLinkDownloads(on)
  save()
}

load()
