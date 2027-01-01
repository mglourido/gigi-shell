// servicios/pantalla/service.ts
// Cola reactiva de gestión de pantallas compartida por QuickSettings (acceso
// rápido) y la sección Pantalla de Ajustes. Fuente única de verdad: estado de
// monitores (poller ref-counted), applyPatch en vivo, persistencia en
// display.json (monitors + global) y scheduler de luz nocturna por reloj.
import { createState } from "ags"
import GLib from "gi://GLib"
import { monitorNeedsUpdate } from "./modes"
import { aplicarMonitor, configurarTearing, configurarVrr, leerMonitoresDelCompositor, type MonitorActual } from "./hyprland"
import { escribirDisplayConfig, loadDisplayConfig, type EstadoLuz, type FranjaPendiente, type ModoActivo } from "./persistencia"
import type { MonitorPref } from "./modes"
import { dentroDeFranja, ruleKey, ultimoDisparo, type Channel } from "./schedule"
import type { NightRule } from "./schedule"
import { type ModoPantalla } from "./modos"
import { detectarCapacidadesDrm, type MonitorCaps } from "./capacidadesDrm"
import { crearControlHyprsunset } from "./hyprsunset"
import { applyBrightness, brightness, brightnessSupported, softwareDim } from "./brightness"
import { DIM_FLOOR } from "./atenuacion"
import { hayJuegosAbiertos, revisionVentanas } from "../juegos/registro"
import { ticReloj } from "../sistema/reloj"
import { hayVentanaDeAlgunaClase } from "../ventanas/ventanasAbiertas"
import { pausaLuzNocturnaApps, pausaLuzNocturnaJuegos } from "../../modulos/ajustes/preferences"

export { loadDisplayConfig } from "./persistencia"
export type { GlobalDisplay } from "./persistencia"

const config = loadDisplayConfig()
const aplicarColor = crearControlHyprsunset()

const [nightLightActive, setNightLightActive] = createState(false)
const [nightLightTemp, setNightLightTemp] = createState(4500)
// Estado efectivo tras la pausa. La atenuación por gamma no cuenta como luz nocturna.
const [nightOn, setNightOn] = createState(false)
export { nightLightActive, nightLightTemp, nightOn }

// Preferencias de monitor persistidas, clave = description (estable entre
// reconexiones/arranques, a diferencia de "HDMI-A-1").
export const monitorPrefs: Record<string, MonitorPref> = config.monitors

// `monitorPrefs` es un objeto plano, sin reactividad: la interfaz que lo lee (profundidad de
// color, gestión de color) no se enteraba de un cambio que no alterase `monitors()`. Esto lo
// avisa; leerlo dentro de un createComputed basta para suscribirse.
export const [revisionPrefs, setRevisionPrefs] = createState(0)

// Estado global reactivo
export const [globalVrrMode, setGlobalVrrMode] = createState(config.global.vrrMode)
export const [allowTearing, setAllowTearing] = createState(config.global.allowTearing)
export const [nightRules, setNightRules] = createState<NightRule[]>(config.global.nightRules)
export const [nightRulesEnabled, setNightRulesEnabledState] = createState(config.global.nightRulesEnabled)
export const [modosPantalla, setModosPantalla] = createState<ModoPantalla[]>(config.global.modos)
const [modoActivo, setModoActivo] = createState<ModoActivo | null>(config.modoActivo)
/** Id del modo activo, o null si manda el horario/el usuario. */
export const idModoActivo = modoActivo((m) => m?.id ?? null)

// Guardado debounced (2 s): brightness.subscribe dispara a menudo, no queremos
// escribir el archivo en cada tick.
let saveTimeout: number | null = null

function writeDisplayConfig() {
  escribirDisplayConfig({
    brightness: brightness.get(),
    nightLightActive: nightLightActive.get(),
    nightLightTemp: nightLightTemp.get(),
    franjasPendientes,
    modoActivo: modoActivo.get(),
    monitors: monitorPrefs,
    global: {
      vrrMode: globalVrrMode.get(),
      allowTearing: allowTearing.get(),
      nightRulesEnabled: nightRulesEnabled.get(),
      nightRules: nightRules.get(),
      modos: modosPantalla.get(),
    },
  })
}

export function saveDisplayConfig() {
  if (saveTimeout !== null) GLib.source_remove(saveTimeout)
  saveTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
    writeDisplayConfig()
    saveTimeout = null
    return GLib.SOURCE_REMOVE
  })
}

// Guardado SÍNCRONO, sin esperar al debounce. Lo usa el guardado de prefs por
// monitor porque display.json dejó de ser solo la fuente de verdad de AGS: lo lee
// también el config de Hyprland (hypr/gigishell/pantalla.lua). Con los 2 s de por
// medio, un `hyprctl reload` disparado justo después de tocar la resolución
// releería el fichero VIEJO y devolvería la pantalla al valor anterior.
export function saveDisplayConfigNow() {
  if (saveTimeout !== null) { GLib.source_remove(saveTimeout); saveTimeout = null }
  writeDisplayConfig()
}

// ── Cómo llegan estas prefs a Hyprland ───────────────────────────────────────
// display.json NO es solo la fuente de verdad de AGS: lo lee también el config
// del compositor (hypr/gigishell/pantalla.lua), que recorre `monitors` y emite un
// `hl.monitor{ output = "desc:…" }` por entrada, DESPUÉS del comodín de
// gigishell/monitores.lua — una spec concreta gana a la comodín, que sigue cubriendo
// los monitores sin preferencia guardada.
//
// Hace falta porque el comodín no lleva más que `preferred/auto/1`: sin nadie que
// aplique las prefs al cargar, cualquier `hyprctl reload` devolvía el monitor a
// modo preferido y escala 1 (240 Hz → 60, 1.25 → 1) sin que AGS se enterara — no
// hay señal de recarga a la que suscribirse, y su poller solo observa. Efecto
// extra: el compositor arranca ya en el modo bueno, sin el parpadeo de la
// re-aplicación.
//
// Antes esto se resolvía volcando además un `monitor-settings.lua` generado. Ya
// no: el config tiene condiciones y bucles, así que lee el JSON directamente. Se
// acabó el dato escrito dos veces, el fichero generado dentro del árbol de git y
// el escapado de la `description` del EDID, que venía del EDID y se interpolaba
// en un chunk (una comilla suelta rompía la config entera).
export function saveMonitorPref(description: string, pref: MonitorPref) {
  if (!description) return
  monitorPrefs[description] = { ...monitorPrefs[description], ...pref }
  setRevisionPrefs(revisionPrefs.get() + 1)
  // Síncrono, no debounced: ver saveDisplayConfigNow().
  saveDisplayConfigNow()
}

// Modo que el ahorro reemplazó en cada monitor (clave = nombre de conector) y al que hay que
// volver al salir. Solo RAM y a propósito: el cambio del ahorro es en vivo y NO toca
// `monitorPrefs`/display.json, así que un AGS que muera con el ahorro puesto no deja
// residuo — el siguiente `hyprctl reload` o inicio de sesión repone los Hz de siempre.
export const modoAntesDelAhorro = new Map<string, string>()

// ── Poller de monitores (ref-counted) ────────────────────────────────────────
export const [monitors, setMonitors] = createState<MonitorActual[]>([])
let lastSig = ""

export function refreshMonitors() {
  leerMonitoresDelCompositor().then(list => {
    if (!list) return
    const sig = list.map((m) =>
      `${m.name}|${m.description}|${m.x},${m.y}|${m.colorManagementPreset}|${m.bitdepth}|${m.width}x${m.height}@${Math.round(m.refreshRate)}|${m.scale}|${m.vrr}|${m.currentFormat}|${m.disabled}|${m.mirrorOf}|${m.focused}|${m.transform}|${(m.availableModes || []).join(",")}`
    ).join(";")
    if (sig !== lastSig) { lastSig = sig; setMonitors(list) }
  }).catch(() => {})
}

// ── Capacidades por monitor (para ocultar ajustes no soportados) ──────────────
// Clave = nombre de conector (eDP-1, HDMI-A-1…). Vacío hasta que detectCaps()
// termine; los ajustes inciertos se ocultan mientras tanto.
export type { MonitorCaps } from "./capacidadesDrm"
export const [monitorCaps, setMonitorCaps] = createState<Record<string, MonitorCaps>>({})

function detectCaps() {
  void detectarCapacidadesDrm().then((caps) => { if (caps) setMonitorCaps(caps) })
}

let pollId: number | null = null
let pollRefs = 0
export function acquirePoll() {
  pollRefs++
  if (pollId === null) {
    refreshMonitors()
    pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => { refreshMonitors(); return GLib.SOURCE_CONTINUE })
  }
}
export function releasePoll() {
  pollRefs = Math.max(0, pollRefs - 1)
  if (pollRefs === 0 && pollId !== null) { GLib.source_remove(pollId); pollId = null }
}

// Aplica un patch parcial a un monitor: resuelve pref completa, persiste, emite
// hyprctl y refresca. `position` sale de patch.position o del estado actual.
export function applyPatch(mon: MonitorActual, patch: Partial<MonitorPref>) {
  // Un modo elegido a mano durante el ahorro manda: el ahorro deja de tener nada que
  // devolver. Sin modo en el patch (p. ej. cambiar la escala) se persiste el modo NORMAL,
  // no el de ahorro, que si no acabaría en display.json como si lo hubiera elegido el usuario.
  if (patch.mode !== undefined) modoAntesDelAhorro.delete(mon.name)
  const resolved: MonitorPref = {
    mode: patch.mode ?? modoAntesDelAhorro.get(mon.name) ?? (mon.width && mon.height && mon.refreshRate
      ? `${mon.width}x${mon.height}@${mon.refreshRate.toFixed(2)}Hz` : "preferred"),
    scale: patch.scale ?? mon.scale,
    enabled: patch.enabled ?? !mon.disabled,
    mirrorOf: patch.mirrorOf ?? (mon.mirrorOf ?? "none"),
    transform: patch.transform ?? (mon.transform ?? 0),
    // Profundidad y color NO salen del monitor en vivo: si el patch no los trae (cambiar la
    // escala, el modo o el VRR) hay que conservar lo guardado. Antes se tiraban, la spec salía
    // sin `bitdepth` y Hyprland volvía a 8 bits, y display.json lo olvidaba para el siguiente
    // arranque.
    bitdepth: patch.bitdepth ?? monitorPrefs[mon.description]?.bitdepth,
    cm: patch.cm ?? monitorPrefs[mon.description]?.cm,
    sdrBrightness: patch.sdrBrightness ?? monitorPrefs[mon.description]?.sdrBrightness,
    sdrSaturation: patch.sdrSaturation ?? monitorPrefs[mon.description]?.sdrSaturation,
    position: patch.position ?? undefined,
  }
  const position = resolved.position && resolved.position !== "auto"
    ? resolved.position
    : `${mon.x}x${mon.y}`
  // Persistir la posición REAL, no la del patch: en vivo el compositor la resuelve
  // solo, pero al recargar el config lee display.json sin nadie que la resuelva, y
  // con "auto" un layout multi-monitor se recolocaría solo.
  resolved.position = position
  saveMonitorPref(mon.description, resolved)
  aplicarMonitor(mon.name, position, resolved).catch(() => {})
    .then(() => { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => { refreshMonitors(); return GLib.SOURCE_REMOVE }) })
}

// Cambia el modo de un monitor SOLO EN VIVO: como `applyPatch` pero sin `saveMonitorPref`.
// Lo usa el modo ahorro, cuyo modo no es una preferencia del usuario y no debe llegar a disco.
export function aplicarModoTemporal(mon: MonitorActual, modeString: string): Promise<unknown> {
  const position = `${mon.x}x${mon.y}`
  const pref: MonitorPref = {
    ...monitorPrefs[mon.description],
    mode: modeString,
    scale: mon.scale,
    enabled: !mon.disabled,
    mirrorOf: mon.mirrorOf ?? "none",
    transform: mon.transform ?? 0,
    position,
  }
  return aplicarMonitor(mon.name, position, pref).catch(() => {})
    .then(() => { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => { refreshMonitors(); return GLib.SOURCE_REMOVE }) })
}

// ── Ajustes globales en vivo ─────────────────────────────────────────────────
export function applyGlobalVrr(mode: number) {
  setGlobalVrrMode(mode); saveDisplayConfig()
  configurarVrr(mode).catch(() => {})
}
export function applyAllowTearing(on: boolean) {
  setAllowTearing(on); saveDisplayConfig()
  configurarTearing(on).catch(() => {})
}

function rulesOn(): boolean { return nightRulesEnabled.get() && nightRules.get().length > 0 }

// La pausa dura mientras haya un juego o una app de la lista abiertos, aunque pierdan el foco.
// Un cambio manual permite ignorarla hasta que se cierre la ventana.
export const [luzPausadaPorJuego, setLuzPausadaPorJuego] = createState(false)
let pausaJuegoIgnorada = false

function hayAppQuePausa(): boolean {
  return hayVentanaDeAlgunaClase(pausaLuzNocturnaApps.get())
}

/** ¿Hay abierta una ventana que retenga la luz: un juego detectado o una app de la lista? */
function hayVentanaQuePausa(): boolean {
  return hayJuegosAbiertos.get() || hayAppQuePausa()
}

// El usuario acaba de tocar la luz a mano: durante una partida eso es decir "esta vez la
// quiero yo", así que se levanta la pausa hasta que el juego cierre (applyNight la repone).
function tocarLuzAMano() {
  if (pausaLuzNocturnaJuegos.get() && !pausaJuegoIgnorada && hayVentanaQuePausa()) pausaJuegoIgnorada = true
}

// ── Programación horaria: disparos ───────────────────────────────────────────
// Cada regla dispara a su hora UNA vez y escribe el estado (ver `schedule.ts`). Lo que el
// usuario haga después se respeta hasta el siguiente disparo: el horario ya no se reimpone
// cada minuto. Tres piezas:
//
// (1) `revisado`: minuto de PARED hasta el que cada canal está repasado. El tick de 60 s
//     dispara el último disparo de cada canal solo si cayó DESPUÉS de esa marca, así que
//     cada disparo actúa una vez, y una suspensión que se salte varios aplica solo el
//     último. `null` = sin repasar: al iniciar sesión (y al editar el horario) se reaplica
//     el estado que el horario establece para esa hora. Por canal, porque el brillo espera
//     al backend (el sondeo DDC tarda ~1 s).
// (2) `franjasPendientes`: al empezar una franja se apunta, por canal, el estado de antes
//     y el que puso. Al acabar, si el canal sigue como la franja lo dejó (el usuario no lo
//     tocó), se devuelve lo de antes; si no, el fin no cambia nada. Es comparar estado y no
//     interceptar cada slider/tecla, así que vale también para lo que llega por udev.
// (3) El apunte vive EN DISCO: el brillo deja residuo físico (la franja lo graba en la
//     firmware del monitor por DDC) y una franja nocturna se sale casi siempre con el PC
//     apagado. Sin apunte, al arrancar `detectDdc()` leía el valor de la franja y se adoptaba
//     como el del usuario (medido: brillo 73 → franja 80 → apagar dentro → arrancar fuera =
//     monitor a 80 y `"brightness":0.8` en disco). Con él, el fin pendiente se cobra al
//     arrancar, comparando con el brillo GUARDADO (`brilloActual`), no con esa lectura.
const franjasPendientes: Record<string, FranjaPendiente> = config.franjasPendientes
const revisado: Record<Channel, number | null> = { temp: null, brightness: null }

/** Margen al comparar brillos: el hardware redondea a enteros por ciento. */
const MARGEN_BRILLO = 0.015

function ahora() {
  const d = GLib.DateTime.new_now_local()
  // Minuto de pared, no epoch: al adelantar la hora, las reglas de la hora saltada quedaban
  // por detrás de `revisado` y no disparaban ese día.
  const pared = d.to_unix() + d.get_utc_offset() / 1e6
  return { hm: { h: d.get_hour(), m: d.get_minute() }, minuto: Math.floor(pared / 60) }
}
function estadoLuz(): EstadoLuz { return { active: nightLightActive.get(), temp: nightLightTemp.get() } }
function mismaLuz(a: EstadoLuz, b: EstadoLuz): boolean {
  return a.active === b.active && (!a.active || a.temp === b.temp)
}

// Hasta el primer repaso del brillo, el brillo "actual" es el guardado en disco: lo que
// publica `detectDdc()` puede ser el residuo de una franja en el monitor (ver (3)) o el
// suelo del tramo hardware si se apagó atenuado por software.
let brilloInicialHecho = false
function brilloActual(): number {
  return loteBrillo?.valor ?? (brilloInicialHecho ? brightness.get() : config.brightness)
}

// Desactivar un modo puede cambiar el brillo varias veces seguidas (devolver lo de antes y
// luego lo que marque el horario). En el portátil cada escritura es un `brightnessctl`
// asíncrono y dos a la vez pueden acabar en cualquier orden, así que solo sale la última.
let loteBrillo: { valor: number | null } | null = null
function fijarBrillo(valor: number) {
  if (loteBrillo) loteBrillo.valor = valor
  else applyBrightness(valor)
}
function agruparBrillo(cambios: () => void) {
  loteBrillo = { valor: null }
  let valor: number | null = null
  try { cambios() } finally { valor = loteBrillo.valor; loteBrillo = null }
  if (valor !== null) applyBrightness(valor)
}

function dispararInicio(canal: Channel, regla: NightRule) {
  const clave = ruleKey(regla)
  const previa = franjasPendientes[clave]
  if (canal === "temp") {
    const t = regla.temp as number
    const aplicado: EstadoLuz = t > 0 ? { active: true, temp: t } : { active: false, temp: nightLightTemp.get() }
    // Reaplicar la misma franja (reiniciar dentro de ella) conserva el "antes" original.
    if (regla.end != null) {
      franjasPendientes[clave] = { ...previa, temp: { antes: previa?.temp?.antes ?? estadoLuz(), aplicado } }
    }
    setNightLightActive(aplicado.active); setNightLightTemp(aplicado.temp)
  } else {
    const aplicado = (regla.brightness as number) / 100
    if (regla.end != null) {
      franjasPendientes[clave] = { ...previa, brightness: { antes: previa?.brightness?.antes ?? brilloActual(), aplicado } }
    }
    fijarBrillo(aplicado)
  }
}

// Fin de una franja (o franja borrada / horario apagado): devuelve el canal a lo de antes si
// nadie lo tocó, y olvida el apunte. Devuelve si cambió el brillo.
function saldarFranja(canal: Channel, clave: string): boolean {
  const f = franjasPendientes[clave]
  let cambioBrillo = false
  if (canal === "temp" && f?.temp) {
    if (mismaLuz(estadoLuz(), f.temp.aplicado)) {
      setNightLightActive(f.temp.antes.active); setNightLightTemp(f.temp.antes.temp)
    }
    delete f.temp
  } else if (canal === "brightness" && f?.brightness) {
    // Sin backend la restauración se perdería en el vacío Y borraría el apunte, que es lo
    // único que recuerda el brillo real: se espera a tenerlo.
    if (!brightnessSupported.get()) return false
    if (Math.abs(brilloActual() - f.brightness.aplicado) < MARGEN_BRILLO) {
      fijarBrillo(f.brightness.antes)
      cambioBrillo = true
    }
    delete f.brightness
  }
  if (f && !f.temp && !f.brightness) delete franjasPendientes[clave]
  return cambioBrillo
}

/** Repasa un canal: si su último disparo aún no se aplicó, lo aplica. Devuelve si tocó algo. */
function repasarCanal(canal: Channel): boolean {
  const { hm, minuto } = ahora()
  const desde = revisado[canal]
  revisado[canal] = minuto
  if (modoActivo.get() || !rulesOn()) return false   // un modo activo suspende el horario
  const d = ultimoDisparo(hm, nightRules.get(), canal)
  if (!d || (desde !== null && minuto - d.hace <= desde)) return false
  if (d.tipo === "inicio") { dispararInicio(canal, d.regla); return true }
  const clave = ruleKey(d.regla)
  const habia = !!franjasPendientes[clave]?.[canal]
  saldarFranja(canal, clave)
  return habia
}

// El brillo, solo con backend. Su PRIMER repaso es además el que decide si se restaura el
// tramo software guardado (ver `initDisplayService`): si el horario no aplicó nada, el valor
// bueno es el del disco.
function repasarBrillo(): boolean {
  if (!brightnessSupported.get()) return false
  if (brilloInicialHecho) return repasarCanal("brightness")
  const aplicado = repasarCanal("brightness")
  brilloInicialHecho = true
  // Restaurar el tramo SOFTWARE del brillo guardado, salvo que el horario acabe de fijar
  // otro. Es la mitad que el hardware no puede recordar: el gamma lo sostiene `hyprsunset`,
  // que muere con la sesión, mientras que el monitor sí conserva su valor DDC. Al arrancar
  // por debajo del suelo, `detectDdc()` lee el mínimo del panel y publica el SUELO (0.35):
  // sin esto la atenuación se perdía y el slider saltaba hacia arriba en cada arranque
  // (medido: gamma 39 → reiniciar → 100). En la zona hardware manda el monitor.
  if (!aplicado && config.brightness < DIM_FLOOR) applyBrightness(config.brightness)
  return aplicado
}

// Repasa los dos canales y reconcilia. Lo llaman el arranque, el tick de 60 s y todo cambio
// en el horario.
function applyRules() {
  const luz = repasarCanal("temp")
  repasarBrillo()   // el brillo se guarda solo: brightness.subscribe(saveDisplayConfig)
  if (luz) saveDisplayConfig()
  applyNight()
}

// Cierra los apuntes que ya no tienen un fin que los vaya a saldar: los de reglas borradas o
// que han dejado de programar ese canal (`seguir` dice cuáles siguen), o todos al apagar el
// horario. Cuentan como el fin de su franja. Con un modo activo se aplaza: la pantalla enseña
// el modo, no lo que dejó la franja, y compararlos perdería el apunte. Lo hace `desactivarModo`.
function saldarHuerfanas(seguir: (clave: string, canal: Channel) => boolean) {
  if (modoActivo.get()) return
  let tocado = false
  for (const clave of Object.keys(franjasPendientes)) {
    for (const canal of ["temp", "brightness"] as Channel[]) {
      if (!franjasPendientes[clave]?.[canal] || seguir(clave, canal)) continue
      saldarFranja(canal, clave)
      tocado = true
    }
  }
  if (tocado) saveDisplayConfig()
}

function applyNight() {
  const hayVentana = hayVentanaQuePausa()
  if (!hayVentana) pausaJuegoIgnorada = false
  const pausada = pausaLuzNocturnaJuegos.get() && !pausaJuegoIgnorada && hayVentana
  setLuzPausadaPorJuego(pausada)
  const temp = !pausada && nightLightActive.get() ? nightLightTemp.get() : null
  setNightOn(temp !== null)

  void aplicarColor(temp, softwareDim.get())
}

// Quick Settings alterna el estado efectivo. El siguiente disparo del horario vuelve a escribirlo.
export function toggleNightNow() {
  setNightLightManual(!nightOn.get())
}

// (1) Toggle manual — enciende/apaga la luz nocturna ahora.
export function setNightLightManual(on: boolean) {
  setNightLightActive(on)
  tocarLuzAMano()
  saveDisplayConfig()
  applyNight()
}

// Temperatura manual (slider). Aplica en vivo con debounce si el manual manda.
let tempDebounce: number | null = null
export function setManualTemp(t: number) {
  // Con la luz apagada solo se edita el valor para más tarde: no se enciende nada. Encendida,
  // cambiarla a mano también levanta la pausa por juego (confirmar la misma cifra, no).
  if (nightLightActive.get() && t !== nightLightTemp.get()) tocarLuzAMano()
  setNightLightTemp(t); saveDisplayConfig()
  if (tempDebounce !== null) GLib.source_remove(tempDebounce)
  tempDebounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => { applyNight(); tempDebounce = null; return GLib.SOURCE_REMOVE })
}

// (2) Toggle de reglas — activa/desactiva la programación por horas. Al activar sin reglas
// se añade una franja por defecto (cálida de 22:00 a 07:00). Sin brillo: programarlo es
// opt-in, no algo que aparezca solo al encender el horario.
// Encender el horario aplica al momento el estado que establece para esta hora (como al
// iniciar sesión); apagarlo cierra las franjas en curso como si hubieran terminado.
export function setNightRulesEnabled(on: boolean) {
  setNightRulesEnabledState(on)
  if (on && nightRules.get().length === 0) {
    setNightRules([{ start: "22:00", end: "07:00", temp: 3500, brightness: null }])
  }
  if (!on) saldarHuerfanas(() => false)
  reaplicarHorario()
}

// Editar el horario se ve al momento: se reaplica el estado que establece para esta hora.
// Antes se cierran las franjas en curso que la edición deja sin fin (borradas, o que han
// dejado de programar ese canal; cambiar sus horas también cambia su clave).
export function setNightRulesAndSave(rules: NightRule[]) {
  setNightRules(rules)
  saldarHuerfanas((clave, canal) => rules.some(r => ruleKey(r) === clave && r[canal] != null))
  reaplicarHorario()
}

function reaplicarHorario() {
  revisado.temp = null; revisado.brightness = null
  saveDisplayConfig(); applyRules()
}

// ── Modos: reglas sin hora que activa el usuario ─────────────────────────────
// Activar un modo escribe el estado, como un disparo, y suspende el horario entero (también el
// canal que el modo no toca). Lo que el usuario cambie a mano mientras tanto vale, pero ni
// desactiva el modo ni lo modifica. La pausa por juego sigue vetando la luz.
function aplicarModo(modo: ModoPantalla) {
  // Al cambiar de un modo a otro, "antes" sigue siendo lo de antes del primero; el canal que
  // el nuevo ya no toca vuelve a ello.
  const previo = modoActivo.get()?.antes ?? {}
  const antes: ModoActivo["antes"] = {}
  if (modo.temp != null) {
    antes.temp = previo.temp ?? estadoLuz()
    setNightLightActive(modo.temp > 0)
    if (modo.temp > 0) setNightLightTemp(modo.temp)
  } else if (previo.temp) {
    setNightLightActive(previo.temp.active); setNightLightTemp(previo.temp.temp)
  }
  if (modo.brightness != null && brightnessSupported.get()) {
    antes.brightness = previo.brightness ?? brilloActual()
    fijarBrillo(modo.brightness / 100)
  } else if (previo.brightness != null) {
    fijarBrillo(previo.brightness)
  }
  setModoActivo({ id: modo.id, antes })
  saveDisplayConfig(); applyNight()
}

// Devuelve lo de antes del modo y, encima, lo que el horario establezca para esta hora.
function desactivarModo() {
  const activo = modoActivo.get()
  if (!activo) return
  agruparBrillo(() => {
    const { temp, brightness: brillo } = activo.antes
    if (temp) { setNightLightActive(temp.active); setNightLightTemp(temp.temp) }
    if (brillo != null) fijarBrillo(brillo)
    setModoActivo(null)
    // Las franjas que acabaron (o se borraron) con el modo puesto se cierran ahora: si no, la
    // siguiente tomaría como "antes" lo que dejó una franja ya terminada.
    const { hm } = ahora()
    saldarHuerfanas((clave, canal) => rulesOn() && nightRules.get().some(r =>
      ruleKey(r) === clave && r[canal] != null && dentroDeFranja(hm, r)))
    reaplicarHorario()
  })
}

/** Activa un modo, o lo desactiva si ya era el activo. */
export function alternarModo(id: string) {
  if (modoActivo.get()?.id === id) { desactivarModo(); return }
  const modo = modosPantalla.get().find(m => m.id === id)
  if (modo) aplicarModo(modo)
}

export function anadirModo(datos: Omit<ModoPantalla, "id">) {
  setModosPantalla([...modosPantalla.get(), { ...datos, id: GLib.uuid_string_random() }])
  saveDisplayConfig()
}

/** Editar los valores del modo activo se ve al momento; cambiarle el nombre no reaplica nada. */
export function editarModo(id: string, cambios: Partial<Omit<ModoPantalla, "id">>) {
  const anterior = modosPantalla.get().find(m => m.id === id)
  if (!anterior) return
  const modo = { ...anterior, ...cambios }
  setModosPantalla(modosPantalla.get().map(m => m.id === id ? modo : m))
  const mismosValores = modo.temp === anterior.temp && modo.brightness === anterior.brightness
  if (modoActivo.get()?.id === id && !mismosValores) aplicarModo(modo)
  else saveDisplayConfig()
}

export function borrarModo(id: string) {
  if (modoActivo.get()?.id === id) desactivarModo()
  setModosPantalla(modosPantalla.get().filter(m => m.id !== id))
  saveDisplayConfig()
}

// ── Re-aplicación al arranque + arranque del scheduler ───────────────────────
let initialized = false
export function initDisplayService() {
  if (initialized) return
  initialized = true

  // Restaurar el estado guardado y reaplicar el que el horario establece para esta hora
  // (`revisado` empieza en null). El brillo guardado NO se restaura aquí —brightness.ts lee
  // el real del hardware—, salvo el tramo software (ver `repasarBrillo`).
  setNightLightActive(config.nightLightActive)
  setNightLightTemp(config.nightLightTemp)
  applyRules()
  brightness.subscribe(saveDisplayConfig)
  brightnessSupported.subscribe(() => { if (repasarBrillo()) saveDisplayConfig() })   // DDC: ~1 s tarde

  // Pausa por juego. NO se llama a `iniciarRegistroJuegos()` desde aquí a propósito:
  // initDisplayService corre al arrancar app.ts (t=0) y arrancar el registro ahí
  // metería en el pintado inicial el parseo de los ~161 .desktop del sistema, que es justo
  // lo que app.ts aparta a los 4 s (ver su comentario). Basta con suscribirse: el registro
  // lo arrancan initAutoDnd/initGamingState y su primera publicación llega aquí. El único
  // hueco es iniciar sesión con un juego YA abierto —imposible en la práctica— y se cierra
  // solo a los 4 s.
  hayJuegosAbiertos.subscribe(() => applyNight())
  pausaLuzNocturnaJuegos.subscribe(() => applyNight())
  // La mitad manual necesita otro disparador: una app de la lista que no sea un juego no
  // mueve `clientesJuego`. `revisionVentanas` sí (el registro lo emite en cada alta, baja,
  // fullscreen y cambio de foco, TAMBIÉN con el escáner apagado), pero por eso mismo es
  // ruidoso: con `follow_mouse = 1` salta cada vez que el puntero cruza de una ventana a
  // otra. Se reconcilia solo cuando el resultado CAMBIA — el resto de las veces es una
  // comparación de cadenas, o ni eso con la lista vacía.
  let ultimaAppQuePausa = hayAppQuePausa()
  const revisarAppsQuePausan = () => {
    const hay = hayAppQuePausa()
    if (hay === ultimaAppQuePausa) return
    ultimaAppQuePausa = hay
    applyNight()
  }
  revisionVentanas.subscribe(revisarAppsQuePausan)
  // Editar la lista reconcilia siempre y refresca el espejo: el usuario acaba de tocar el
  // ajuste y espera verlo aplicado, así que aquí no se ahorra la llamada.
  pausaLuzNocturnaApps.subscribe(() => {
    ultimaAppQuePausa = hayAppQuePausa()
    applyNight()
  })

  // El tramo software se reconcilia como la temperatura, pero CON DEBOUNCE: arrastrar el
  // slider por la zona baja emite un cambio por píxel, y cada uno es un `hyprctl`.
  let gammaDebounce: number | null = null
  softwareDim.subscribe(() => {
    if (gammaDebounce !== null) GLib.source_remove(gammaDebounce)
    gammaDebounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
      applyNight(); gammaDebounce = null; return GLib.SOURCE_REMOVE
    })
  })

  // Re-aplicar preferencias por monitor (solo lo que difiera, para no pelear con
  // el comodín ni parpadear). Con gigishell/pantalla.lua leyendo display.json esto ya
  // no debería tener nada que hacer — se queda como red por si la spec `desc:` no
  // casa o el config no llegó a cargar ese módulo. idle_add = siguiente tick, sin
  // delay fijo.
  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    if (Object.keys(monitorPrefs).length > 0) {
      leerMonitoresDelCompositor().then(list => {
        if (!list) return
        let backfilled = false
        for (const mon of list) {
          const pref = monitorPrefs[mon.description]
          if (!pref) continue
          // Las prefs guardadas antes de que se persistiera la posición no la traen,
          // y sin ella la spec saldría con "auto" (un layout multi-monitor se
          // recolocaría solo al recargar). La tomamos de la real.
          if (!pref.position) { pref.position = `${mon.x}x${mon.y}`; backfilled = true }
          if (!monitorNeedsUpdate(mon, pref)) continue
          aplicarMonitor(mon.name, pref.position, pref).catch(() => {})
        }
        // Síncrono: el backfill es justo lo que gigishell/pantalla.lua necesita leer
        // en la próxima recarga, y esa recarga puede llegar antes que el debounce.
        if (backfilled) saveDisplayConfigNow()
      }).catch(() => {})
    }
    return GLib.SOURCE_REMOVE
  })

  // Globales
  const g = config.global
  if (g.vrrMode !== 0) configurarVrr(g.vrrMode).catch(() => {})
  if (g.allowTearing) configurarTearing(true).catch(() => {})

  // Repaso cada minuto: aplica los disparos del horario que hayan llegado (temp y brillo).
  // Cuelga del tic compartido de `servicios/sistema/reloj.ts` y no de un temporizador
  // propio: aquel contaba 60 s desde el arranque de AGS, así que despertaba en otra fase
  // del minuto que el reloj de la barra y los monitores de `hypr/scripts/` (alineados
  // a :00 por `lib/espera.sh`), y una regla de las 20:00 podía entrar hasta 59 s tarde.
  // El tic cae en el cambio de minuto y se realinea solo al volver de suspensión.
  ticReloj.subscribe(applyRules)

  // Capacidades de hardware (para ocultar ajustes no soportados por monitor)
  detectCaps()
}
