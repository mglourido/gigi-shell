import GLib from "gi://GLib"
import { leerObjetoOApartar } from "../../utilidades/apartarRoto"
import type { MonitorPref } from "./modes"
import { normalizeRules, type NightRule } from "./schedule"
import { normalizarModos, type ModoPantalla } from "./modos"

// Contrato de gigishell/pantalla.lua y del inicializador.
const DISPLAY_CONFIG_PATH = `${GLib.get_user_config_dir()}/gigishell/display.json`

export interface GlobalDisplay {
  vrrMode: number             // 0 off, 1 on, 2 pantalla completa, 3 solo videojuegos (fullscreen_game)
  allowTearing: boolean
  nightRulesEnabled: boolean  // ¿programación por horas activada?
  nightRules: NightRule[]     // reglas hora→{luz nocturna, brillo}
  modos: ModoPantalla[]       // modos que se activan a mano
}

/** Estado de la luz nocturna tal como lo escribe un disparo (el mismo que el interruptor). */
export type EstadoLuz = { active: boolean; temp: number }

/** Apunte de una franja en curso, por canal: el estado de justo antes de que empezara y el
 *  que puso ella. NO es configuración del usuario. Vive en disco porque el fin de la franja
 *  **cruza apagados** (una franja 00:00→07:00 se sale casi siempre con el PC apagado) y el
 *  brillo deja residuo físico en el monitor. Ver `dispararFin`. */
export type FranjaPendiente = {
  temp?: { antes: EstadoLuz; aplicado: EstadoLuz }
  brightness?: { antes: number; aplicado: number }   // 0..1
}

/** Modo activo y el estado de antes de activarlo, solo de los canales que toca. En disco: el
 *  modo sigue activo al reiniciar la sesión y al desactivarlo hay que devolver lo de antes. */
export type ModoActivo = { id: string; antes: { temp?: EstadoLuz; brightness?: number } }

export interface DisplayConfig {
  brightness: number
  nightLightActive: boolean
  nightLightTemp: number
  franjasPendientes: Record<string, FranjaPendiente>
  modoActivo: ModoActivo | null
  monitors: Record<string, MonitorPref>
  global: GlobalDisplay
}

const esLuz = (v: any): v is EstadoLuz =>
  !!v && typeof v.active === "boolean" && typeof v.temp === "number"
const esNum = (v: any): v is number => typeof v === "number" && Number.isFinite(v)

function leerModoActivo(raw: any, modos: ModoPantalla[]): ModoActivo | null {
  if (!modos.some(m => m.id === raw?.id)) return null
  const antes: ModoActivo["antes"] = {}
  if (esLuz(raw.antes?.temp)) antes.temp = raw.antes.temp
  if (esNum(raw.antes?.brightness)) antes.brightness = raw.antes.brightness
  return { id: raw.id, antes }
}

// Apuntes de franjas en curso. Migra el formato anterior (`brightnessWindow`: un único
// apunte de brillo con clave `inicio-fin|valor`), que sin migrar perdería el brillo previo
// si la actualización llega con una franja nocturna a medias.
function leerFranjasPendientes(c: any): Record<string, FranjaPendiente> {
  const out: Record<string, FranjaPendiente> = {}
  const raw = c?.franjasPendientes
  if (raw && typeof raw === "object") {
    for (const [clave, f] of Object.entries<any>(raw)) {
      const p: FranjaPendiente = {}
      if (f?.temp && esLuz(f.temp.antes) && esLuz(f.temp.aplicado)) p.temp = f.temp
      if (f?.brightness && esNum(f.brightness.antes) && esNum(f.brightness.aplicado)) p.brightness = f.brightness
      if (p.temp || p.brightness) out[clave] = p
    }
  }
  const w = c?.brightnessWindow
  if (w && typeof w.key === "string" && esNum(w.before)) {
    const [clave, valor] = w.key.split("|")
    const aplicado = Number(valor) / 100
    if (clave && Number.isFinite(aplicado)) {
      out[clave] = { ...out[clave], brightness: { antes: w.before, aplicado } }
    }
  }
  return out
}

function objeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? valor as Record<string, unknown> : {}
}

function leerMonitores(valor: unknown): Record<string, MonitorPref> {
  return Object.fromEntries(Object.entries(objeto(valor)).flatMap(([nombre, datos]) => {
    const bruto = objeto(datos)
    if (!Object.keys(bruto).length) return []
    const pref: MonitorPref = {}
    for (const campo of ["mode", "mirrorOf", "cm", "position"] as const) {
      if (typeof bruto[campo] === "string") pref[campo] = bruto[campo]
    }
    for (const campo of ["scale", "transform", "bitdepth", "sdrBrightness", "sdrSaturation"] as const) {
      if (esNum(bruto[campo])) pref[campo] = bruto[campo]
    }
    if (typeof bruto.enabled === "boolean") pref.enabled = bruto.enabled
    return Object.keys(pref).length ? [[nombre, pref]] : []
  }))
}

export function loadDisplayConfig(): DisplayConfig {
  const c = leerObjetoOApartar(DISPLAY_CONFIG_PATH) ?? {}
  const g = objeto(c.global)
  const modos = normalizarModos(g.modos)
  return {
    brightness: esNum(c.brightness) ? Math.min(1, Math.max(0, c.brightness)) : 0.5,
    nightLightActive: c.nightLightActive === true,
    nightLightTemp: esNum(c.nightLightTemp) ? c.nightLightTemp : 4500,
    franjasPendientes: leerFranjasPendientes(c),
    modoActivo: leerModoActivo(c.modoActivo, modos),
    monitors: leerMonitores(c.monitors),
    global: {
      vrrMode: esNum(g.vrrMode) && Number.isInteger(g.vrrMode) && g.vrrMode >= 0 && g.vrrMode <= 3 ? g.vrrMode : 0,
      allowTearing: g.allowTearing === true,
      nightRulesEnabled: g.nightRulesEnabled === true,
      nightRules: normalizeRules(g.nightRules),
      modos,
    },
  }
}

export function escribirDisplayConfig(config: DisplayConfig) {
  try {
    const disco = leerObjetoOApartar(DISPLAY_CONFIG_PATH)
    if (!disco) return
    const monitores = objeto(disco.monitors)
    const actualizados = Object.fromEntries(Object.entries(config.monitors).map(([nombre, pref]) =>
      [nombre, { ...objeto(monitores[nombre]), ...pref }],
    ))
    // Si una versión nueva añade campos o hay monitores desconectados, se conservan al editar otro ajuste.
    const { brightnessWindow: _migrada, ...resto } = disco
    const salida = {
      ...resto, ...config,
      monitors: { ...monitores, ...actualizados },
      global: { ...objeto(disco.global), ...config.global },
    }
    GLib.mkdir_with_parents(GLib.path_get_dirname(DISPLAY_CONFIG_PATH), 0o755)
    GLib.file_set_contents(DISPLAY_CONFIG_PATH, JSON.stringify(salida))
  } catch (error) {
    console.error("[pantalla] No se pudo guardar:", error)
  }
}
