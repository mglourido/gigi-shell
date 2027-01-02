// servicios/energia/powerState.ts
// Battery / power-save state for the shell. Detects "power save" from the real battery level
// (there is no Hyprland-level power-save signal, so we derive it from AstalBattery) and exposes
// a flag other subsystems can use to suspend battery-consuming background work.
//
// Config lives OUTSIDE the ags config tree, in the conventional XDG config dir under its own
// namespace: ~/.config/power-save/config.json.
import { createState } from "ags"
import GLib from "gi://GLib"
import AstalBattery from "gi://AstalBattery"
import textos from "../../textos/ajustes/energia.json" with { type: "json" }
import { formatearTexto } from "../../textos/formatear.ts"
import { rutaXdgConfig } from "../almacenamiento/rutas.ts"
import {
  clampPct, crearPowerConfigPredeterminada, normalizarListaApps, normalizarPowerConfig, type PowerConfig,
  type BrilloAhorroModo, type SfPpd, type SfTlp, type TiempoAhorro,
} from "./powerConfig.ts"
export type { BrilloAhorroModo, SfPpd, SfTlp, TiempoAhorro } from "./powerConfig.ts"

const POWER_CONFIG_PATH = rutaXdgConfig("power-save/config.json")

function loadConfig(): PowerConfig {
  try {
    const [ok, content] = GLib.file_get_contents(POWER_CONFIG_PATH)
    if (ok) return normalizarPowerConfig(JSON.parse(new TextDecoder().decode(content)))
  } catch (_) {}
  return crearPowerConfigPredeterminada()
}

const initial = loadConfig()
// El clic derecho en la barra puede apagar también el ahorro automático.
// Esta excepción dura hasta reiniciar AGS o activar el ahorro manualmente.
let ahorroDesactivadoHastaReinicio = false

// ── Persisted user settings ────────────────────────────────────────────────────
export const [powerSaveThreshold, _setThreshold] = createState(initial.thresholdPct)
// Hyprland limpia este valor antes de lanzar el shell desde su autostart.
// AGS lo restaura tal cual para conservar el ahorro al recargar solo la interfaz.
export const [forcePowerSave, _setForcePowerSave] = createState(initial.forcePowerSave)
export const [suspendNotifFilters, _setSuspend] = createState(initial.suspendNotifFilters)
export const [pauseWsPreviewInPowerSave, _setPauseWsPreview] = createState(initial.pauseWsPreview)
export const [hideSpotifyBarInPowerSave, _setHideSpotifyBar] = createState(initial.hideSpotifyBar)
export const [freezeBackgroundInPowerSave, _setFreezeBackground] = createState(initial.freezeBackground)
export const [fallbackWaveInPowerSave, _setFallbackWave] = createState(initial.fallbackWave)
export const [hideMascotaInPowerSave, _setHideMascota] = createState(initial.hideMascota)
export const [opaquePanelsInPowerSave, _setOpaquePanels] = createState(initial.opaquePanels)
export const [opaqueWindowsInPowerSave, _setOpaqueWindows] = createState(initial.opaqueWindows)
export const [reduceBrightnessInPowerSave, _setReduceBrightness] = createState(initial.reduceBrightness)
export const [powerSaveBrightnessMode, _setBrightnessMode] = createState(initial.brightnessMode)
export const [powerSaveBrightnessPct, _setBrightnessPct] = createState(initial.brightnessPct)
export const [powerSaveBrightnessDropPct, _setBrightnessDropPct] = createState(initial.brightnessDropPct)
export const [reduceRefreshInPowerSave, _setReduceRefresh] = createState(initial.reduceRefresh)
export const [powerSaveRefreshHz, _setRefreshHz] = createState(initial.refreshHz)
export const [tlpAutoInPowerSave, _setTlpAuto] = createState(initial.tlpAuto)
export const [tlpSavInPowerSave, _setTlpSav] = createState(initial.tlpSav)
export const [idleOverrideInPowerSave, _setIdleOverride] = createState(initial.idleOverride)
export const [idleDpmsAhorro, _setIdleDpms] = createState(initial.idleDpms)
export const [idleLockAhorro, _setIdleLock] = createState(initial.idleLock)
export const [idleSuspendAhorro, _setIdleSuspend] = createState(initial.idleSuspend)

// ── Ajustes de la suspensión falsa ─────────────────────────────────────────────
// Solo AJUSTES. El estado vivo (activa/no, plazo, pid) es de `suspensionFalsa.ts` y no
// pasa por este fichero ni por el disco de aquí: un crash de AGS tiene que devolver el
// escritorio a su sitio, y para eso el estado tiene que morirse con el proceso.
export const [sfBloquear, _setSfLock] = createState(initial.sfLock)
export const [sfNoMolestar, _setSfDnd] = createState(initial.sfDnd)
export const [sfSilenciarNotificaciones, _setSfMuteNotis] = createState(initial.sfMuteNotis)
export const [sfSilenciarReloj, _setSfMuteReloj] = createState(initial.sfMuteReloj)
export const [sfApagarLeds, _setSfLeds] = createState(initial.sfLeds)
export const [sfPerfilTlp, _setSfTlp] = createState<SfTlp>(initial.sfTlp)
export const [sfPerfilEnergia, _setSfPpd] = createState<SfPpd>(initial.sfPpd)
export const [sfAppsCongeladas, _setSfFreezeApps] = createState<string[]>(initial.sfFreezeApps)
export const [sfMinutosSuspensionReal, _setSfSuspendMin] = createState(initial.sfSuspendMin)
export const [sfSustituirReal, _setSfSustituirReal] = createState(initial.sfSustituirReal)
export const [sfApagarBluetooth, _setSfBluetooth] = createState(initial.sfBluetooth)
export const [sfSilenciarAudio, _setSfMuteAudio] = createState(initial.sfMuteAudio)

// El apunte del brillo previo (ver `brightnessBefore` arriba). No es reactivo: su único
// consumidor es `brilloAhorro.ts`, que lo lee al arrancar y lo reescribe en las dos
// transiciones. Se guarda SÍNCRONO —no por el debounce de 600 ms de `persist()`— porque
// justo después de escribirlo se cambia el brillo de verdad: si AGS muriera en esa
// ventana, el disco diría que no hay nada que restaurar y la pantalla se quedaría baja.
let brilloAntesDelAhorro: number | null = initial.brightnessBefore
export function leerBrilloAntesDelAhorro(): number | null { return brilloAntesDelAhorro }
export function guardarBrilloAntesDelAhorro(v: number | null): void {
  brilloAntesDelAhorro = v
  persistAhora()
}

let saveTimer: number | null = null
function persist() {
  if (saveTimer !== null) GLib.source_remove(saveTimer)
  saveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
    persistAhora()
    saveTimer = null
    return GLib.SOURCE_REMOVE
  })
}

function persistAhora() {
  try {
    const dir = GLib.path_get_dirname(POWER_CONFIG_PATH)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o755)
    GLib.file_set_contents(POWER_CONFIG_PATH, JSON.stringify({
      thresholdPct: powerSaveThreshold.get(),
      forcePowerSave: forcePowerSave.get(),
      suspendNotifFilters: suspendNotifFilters.get(),
      pauseWsPreview: pauseWsPreviewInPowerSave.get(),
      hideSpotifyBar: hideSpotifyBarInPowerSave.get(),
      freezeBackground: freezeBackgroundInPowerSave.get(),
      fallbackWave: fallbackWaveInPowerSave.get(),
      hideMascota: hideMascotaInPowerSave.get(),
      opaquePanels: opaquePanelsInPowerSave.get(),
      opaqueWindows: opaqueWindowsInPowerSave.get(),
      reduceBrightness: reduceBrightnessInPowerSave.get(),
      brightnessMode: powerSaveBrightnessMode.get(),
      brightnessPct: powerSaveBrightnessPct.get(),
      brightnessDropPct: powerSaveBrightnessDropPct.get(),
      reduceRefresh: reduceRefreshInPowerSave.get(),
      refreshHz: powerSaveRefreshHz.get(),
      tlpAuto: tlpAutoInPowerSave.get(),
      tlpSav: tlpSavInPowerSave.get(),
      idleOverride: idleOverrideInPowerSave.get(),
      idleDpms: idleDpmsAhorro.get(),
      idleLock: idleLockAhorro.get(),
      idleSuspend: idleSuspendAhorro.get(),
      brightnessBefore: brilloAntesDelAhorro,
      sfLock: sfBloquear.get(),
      sfDnd: sfNoMolestar.get(),
      sfMuteNotis: sfSilenciarNotificaciones.get(),
      sfMuteReloj: sfSilenciarReloj.get(),
      sfLeds: sfApagarLeds.get(),
      sfTlp: sfPerfilTlp.get(),
      sfPpd: sfPerfilEnergia.get(),
      sfFreezeApps: sfAppsCongeladas.get(),
      sfSuspendMin: sfMinutosSuspensionReal.get(),
      sfSustituirReal: sfSustituirReal.get(),
      sfBluetooth: sfApagarBluetooth.get(),
      sfMuteAudio: sfSilenciarAudio.get(),
    }))
  } catch (e) {
    console.error("[power] save failed:", e)
  }
}

export function setPowerSaveThreshold(v: number) {
  _setThreshold(clampPct(v))
  recompute()
  persist()
}
export function setForcePowerSave(v: boolean) {
  if (v) ahorroDesactivadoHastaReinicio = false
  _setForcePowerSave(v)
  recompute()
  persist()
}
export function desactivarAhorroHastaReinicio(): void {
  ahorroDesactivadoHastaReinicio = true
  _setForcePowerSave(false)
  recompute()
  persist()
}
export function setSuspendNotifFilters(v: boolean) {
  _setSuspend(v)
  recompute()
  persist()
}
export function setPauseWsPreviewInPowerSave(v: boolean) {
  _setPauseWsPreview(v)
  recompute()
  persist()
}
export function setHideSpotifyBarInPowerSave(v: boolean) {
  _setHideSpotifyBar(v)
  recompute()
  persist()
}
export function setFreezeBackgroundInPowerSave(v: boolean) {
  _setFreezeBackground(v)
  recompute()
  persist()
}
export function setFallbackWaveInPowerSave(v: boolean) {
  _setFallbackWave(v)
  recompute()
  persist()
}
export function setHideMascotaInPowerSave(v: boolean) {
  _setHideMascota(v)
  recompute()
  persist()
}
export function setOpaquePanelsInPowerSave(v: boolean) {
  _setOpaquePanels(v)
  recompute()
  persist()
}
export function setOpaqueWindowsInPowerSave(v: boolean) {
  _setOpaqueWindows(v)
  recompute()
  persist()
}
export function setReduceBrightnessInPowerSave(v: boolean) {
  _setReduceBrightness(v)
  recompute()
  persist()
}
export function setPowerSaveBrightnessMode(v: BrilloAhorroModo) {
  _setBrightnessMode(v === "relativo" ? "relativo" : "fijo")
  recompute()
  persist()
}
export function setPowerSaveBrightnessPct(v: number) {
  _setBrightnessPct(clampPct(v))
  recompute()
  persist()
}
export function setPowerSaveBrightnessDropPct(v: number) {
  _setBrightnessDropPct(clampPct(v))
  recompute()
  persist()
}
export function setReduceRefreshInPowerSave(v: boolean) {
  _setReduceRefresh(v)
  recompute()
  persist()
}
export function setPowerSaveRefreshHz(v: number) {
  const n = Math.round(v)
  if (!Number.isFinite(n) || n < 1 || n > 1000) return
  _setRefreshHz(n)
  recompute()
  persist()
}
export function setTlpAutoInPowerSave(v: boolean) {
  _setTlpAuto(v)
  recompute()
  persist()
}
export function setTlpSavInPowerSave(v: boolean) {
  _setTlpSav(v)
  recompute()
  persist()
}
export function setIdleOverrideInPowerSave(v: boolean) {
  _setIdleOverride(v)
  recompute()
  persist()
}
export function setIdleDpmsAhorro(v: TiempoAhorro) {
  _setIdleDpms({ min: Math.max(1, Math.round(v.min)), on: v.on })
  recompute()
  persist()
}
export function setIdleLockAhorro(v: TiempoAhorro) {
  _setIdleLock({ min: Math.max(1, Math.round(v.min)), on: v.on })
  recompute()
  persist()
}
export function setIdleSuspendAhorro(v: TiempoAhorro) {
  _setIdleSuspend({ min: Math.max(1, Math.round(v.min)), on: v.on })
  recompute()
  persist()
}

// Los ajustes de la suspensión falsa NO llaman a `recompute()`: no entran en ninguno de
// los derivados de la batería. Solo se persisten (y `suspensionFalsa.ts` los lee al
// entrar y al salir, que es cuando importan).
export function setSfBloquear(v: boolean) { _setSfLock(v); persist() }
export function setSfNoMolestar(v: boolean) { _setSfDnd(v); persist() }
export function setSfSilenciarNotificaciones(v: boolean) { _setSfMuteNotis(v); persist() }
export function setSfSilenciarReloj(v: boolean) { _setSfMuteReloj(v); persist() }
export function setSfApagarLeds(v: boolean) { _setSfLeds(v); persist() }
export function setSfPerfilTlp(v: SfTlp) {
  _setSfTlp(v === "ahorro" || v === "normal" ? v : "no-tocar")
  persist()
}
export function setSfPerfilEnergia(v: SfPpd) {
  _setSfPpd(v === "power-saver" || v === "balanced" ? v : "no-tocar")
  persist()
}
/** Tope de 24 h y suelo de 0 (= desactivado). El tope no es paranoia: el campo es un
 *  número que teclea una persona y un plazo absurdo se guarda igual de bien que uno
 *  bueno, pero luego no hay forma de distinguir "se me fue un dígito" de "lo quiso así"
 *  mirando el chip de la barra. */
export function setSfMinutosSuspensionReal(v: number) {
  const n = Math.round(v)
  _setSfSuspendMin(Number.isFinite(n) && n > 0 ? Math.min(1440, n) : 0)
  persist()
}
export function setSfSustituirReal(v: boolean) { _setSfSustituirReal(v); persist() }
export function setSfApagarBluetooth(v: boolean) { _setSfBluetooth(v); persist() }
export function setSfSilenciarAudio(v: boolean) { _setSfMuteAudio(v); persist() }
/** Reemplaza el allowlist entero (la UI edita la lista completa, no entradas sueltas). */
export function setSfAppsCongeladas(v: string[]) {
  _setSfFreezeApps(normalizarListaApps(v))
  persist()
}

// ── Derived power state ─────────────────────────────────────────────────────────
// powerSaveActive: on battery and at/under the threshold.
// notifProcessingSuspended: powerSaveActive AND the user opted in to suspending notif filters.
export const [powerSaveActive, _setPowerSaveActive] = createState(false)
export const [notifProcessingSuspended, _setSuspended] = createState(false)
// wsPreviewSuspended: powerSaveActive AND the user opted in to pausing the workspace preview.
export const [wsPreviewSuspended, _setWsPreviewSuspended] = createState(false)
// spotifyBarSuspended: powerSaveActive AND the user opted in to hiding the Spotify pill.
// Barra.tsx lo usa para DESMONTAR el widget (no solo ocultarlo): la pastilla trae un timer
// de 1 s y el waveform engancha el reloj de FRAMES del monitor (240 Hz en este equipo,
// medido), y un widget meramente invisible seguiría pagando ambos. Al desmontarlo, su
// handler de "destroy" quita el timer, suelta el tick callback y cancela la suscripción.
export const [spotifyBarSuspended, _setSpotifyBarSuspended] = createState(false)
// backgroundJobsSuspended: powerSaveActive AND the user opted in to freezing background work.
// A diferencia de los tres de arriba, este NO lo consume ningún widget: lo publica
// gamingState.ts en runtime-state.json para el lado BASH (lib/gaming-gate.sh), que congela
// el mismo sondeo prescindible que ya congela al jugar (actualizaciones, SMART, unidades).
// Se combina aquí, y no en los scripts, a propósito: rederivar allí "¿ahorro activo?" ya salió mal
// una vez —/sys/class/power_supply lista también la pila del ratón— y
// AstalBattery/upower ya distingue la batería del equipo. Una sola fuente de verdad.
export const [backgroundJobsSuspended, _setBackgroundJobsSuspended] = createState(false)
// spectrumSuspended: powerSaveActive AND the user opted in to dropping the audio analysis.
// Lo consume OndaSpotify.tsx para NO lanzar `cava` y ceder a su animación procedimental, que
// no cuesta ni un proceso. Es un escalón ANTES que spotifyBarSuspended: con este la pastilla
// se sigue viendo y la onda se sigue moviendo, solo deja de seguir la música. Van por separado
// a propósito — quien quiera conservar el reproductor visible durante el ahorro puede querer
// justo eso y aun así no pagar la captura de audio.
export const [spectrumSuspended, _setSpectrumSuspended] = createState(false)
// mascotaSuspended: powerSaveActive AND the user opted in to hiding the desktop pet.
// `Lagarto.tsx` lo suma a su `visible`, que ahí NO es solo cosmético: la ventana se
// desmapea y su suscripción a `visible` para el temporizador de la marcha, así que oculto
// no cuesta ni un timeout ni un frame (el propio fichero ya lo documenta). Y eso es lo que
// se busca: el lagarto anima varias veces por segundo y cada uno es un commit de una capa
// layer-shell que Hyprland tiene que recomponer. Por diseño solo pasea cuando el escritorio
// está vacío o sin foco — o sea, justo en los ratos en que el equipo estaría en reposo y la
// batería no debería estar pagando una animación decorativa.
export const [mascotaSuspended, _setMascotaSuspended] = createState(false)
// transparenciaSuspendida: powerSaveActive AND the user opted in to opaque panels.
// Lo consume `opacidadAhorro.ts`, que redefine las variables `--lamina-*` del tema.
// Lo que se ahorra no es GTK —pintar un color sólido o uno con alfa cuesta lo mismo—
// sino HYPRLAND: cada lámina translúcida lleva `blur = true` en `hypr/gigishell/reglas.lua`
// (quick-settings, notification-panel, calendar-panel, orion, osd), y desenfocar lo que
// se ve por debajo es trabajo de GPU por fotograma mientras el panel esté abierto. Con
// la lámina opaca, GTK declara la región como opaca y el compositor puede saltarse tanto
// el desenfoque como el pintado del escritorio de detrás. Es la única medida de la
// sección que ahorra mientras el usuario MIRA algo, no mientras el equipo está en reposo.
export const [transparenciaSuspendida, _setTransparenciaSuspendida] = createState(false)
// opacidadVentanasForzada: powerSaveActive AND the user opted in to opaque windows.
// El gemelo del de arriba para las ventanas DEL COMPOSITOR, y por eso su consumidor no es
// un widget: `opacidadVentanas.ts` lo publica en ~/.config/gigishell/opacidad-ventanas.json y
// llama a `GiGiShell.opacidad_ahorro()` de `hypr/gigishell/ventanas.lua`, que es quien conoce la
// opacidad a la que hay que VOLVER (0.92 para las ventanas sin foco). Se combina aquí, como
// todos los demás, para que el lado Lua no tenga que rederivar "¿hay ahorro?".
export const [opacidadVentanasForzada, _setOpacidadVentanasForzada] = createState(false)
// Pre-composed human label so the UI doesn't have to combine three states in one binding.
export const [batteryStatusText, _setBatteryStatusText] = createState(textos.estado.sinBateria)

// ── Batería en crudo ────────────────────────────────────────────────────────────
// Los tres datos que `recompute()` ya lee de AstalBattery, publicados tal cual para quien
// necesite decidir con OTRO umbral que el del ahorro. Se exportan desde aquí, y no
// conectando un segundo AstalBattery en el módulo consumidor, para que solo haya una fuente
// de verdad de "hay batería / está cargando / va por X %": es el mismo criterio que ya
// documenta `backgroundJobsSuspended` sobre rederivar el estado de batería en bash.
export const [bateriaPresente, _setBateriaPresente] = createState(false)
export const [bateriaCargando, _setBateriaCargando] = createState(false)
/** Carga en porcentaje ENTERO (0..100), no la fracción 0..1 de AstalBattery. */
export const [bateriaNivel, _setBateriaNivel] = createState(0)

const bat = (() => { try { return AstalBattery.get_default() } catch { return null } })()

// Segundo motivo de las suspensiones del shell, además del ahorro: la SUSPENSIÓN FALSA.
// Es una variable suelta y no un `createState` importado de `suspensionFalsa.ts` para no
// cerrar un ciclo de importación (aquel módulo lee los ajustes `sf*` de este). Vive en
// RAM y solo en RAM, que es el diseño: ver «NO reusar forcePowerSave» en
// docs/suspension-falsa.md. Su ciclo de vida es independiente del interruptor manual
// de ahorro, que Hyprland desactiva desde su autostart.
let motivoSuspensionFalsa = false
export function fijarMotivoSuspensionFalsa(v: boolean): void {
  if (motivoSuspensionFalsa === v) return
  motivoSuspensionFalsa = v
  recompute()
}

// ── Modo gaming ─────────────────────────────────────────────────────────────
// Excluye al ahorro: con él activo `powerSaveActive` es falso aunque la batería esté baja,
// y el ahorro forzado se apaga y NO vuelve al salir. Solo en RAM, como GameMode. Lo fija
// `gamemode.ts`; la variable va aparte del estado para que quien reaccione a
// `powerSaveActive` (`tlpPerfil.ts`) ya lea el valor nuevo dentro de ese mismo aviso.
let gamingActivo = false
export const [modoGaming, _setModoGaming] = createState(false)
export const hayModoGaming = (): boolean => gamingActivo
export function fijarModoGaming(v: boolean): void {
  // Antes de la guarda: pedir gaming otra vez mientras el registro anterior aún se
  // apaga (el ahorro forzado pudo encenderse en ese hueco) también lo retira.
  if (v && forcePowerSave.get()) {
    _setForcePowerSave(false)
    persist()
  }
  if (gamingActivo === v) return
  gamingActivo = v
  recompute()
  _setModoGaming(v)
}

function recompute() {
  const present = !!(bat && bat.isPresent)
  const charging = present ? bat!.charging : false
  const pct = present ? Math.round(bat!.percentage * 100) : 0
  _setBateriaPresente(present)
  _setBateriaCargando(charging)
  _setBateriaNivel(pct)
  _setBatteryStatusText(present
    ? formatearTexto(charging ? textos.estado.bateriaCargando : textos.estado.bateria, { porcentaje: pct })
    : textos.estado.sinBateria)

  // pct > 0 guards against a transient 0 read before the proxy has the real value.
  // forcePowerSave overrides the battery-derived condition: it turns power-save ON regardless
  // of level/charging/presence, so it also works on a desktop with no battery.
  const active = !gamingActivo && !ahorroDesactivadoHastaReinicio
    && (forcePowerSave.get() || (present && !charging && pct > 0 && pct <= powerSaveThreshold.get()))
  _setPowerSaveActive(active)
  _setSuspended(active && suspendNotifFilters.get())
  // La suspensión falsa enciende TODAS estas sin mirar los interruptores del ahorro, y no
  // es un descuido: allí cada uno existe porque la medida se ve o cuesta algo mientras el
  // usuario está delante. Aquí no hay nadie delante y la pantalla está apagada, así que la
  // pregunta que responden esos interruptores no se plantea. `powerSaveActive` en cambio NO
  // se toca: sigue significando "batería baja", y falsearlo haría mentir al indicador de
  // batería y a todo lo que lo lee.
  const sf = motivoSuspensionFalsa
  // notifProcessingSuspended se queda FUERA a propósito: no es una medida de gasto sino un
  // cambio en cómo se procesan las notificaciones, y la suspensión falsa ya tiene su propio
  // trato para ellas (DND + los dos ajustes de silencio). Que además se pausaran los filtros
  // cambiaría el historial que el usuario se encuentra al volver.
  _setWsPreviewSuspended(sf || (active && pauseWsPreviewInPowerSave.get()))
  _setSpotifyBarSuspended(sf || (active && hideSpotifyBarInPowerSave.get()))
  _setBackgroundJobsSuspended(sf || (active && freezeBackgroundInPowerSave.get()))
  _setSpectrumSuspended(sf || (active && fallbackWaveInPowerSave.get()))
  _setMascotaSuspended(sf || (active && hideMascotaInPowerSave.get()))
  _setTransparenciaSuspendida(sf || (active && opaquePanelsInPowerSave.get()))
  _setOpacidadVentanasForzada(sf || (active && opaqueWindowsInPowerSave.get()))
}

if (bat) {
  bat.connect("notify::percentage", recompute)
  bat.connect("notify::charging", recompute)
  bat.connect("notify::is-present", recompute)
}
recompute()
