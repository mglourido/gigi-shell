import { NOMBRE_TEMA_VALIDO } from "./cursores"

export interface DeviceSettings {
  kbLayout: string
  kbVariant: string
  repeatRate: number
  repeatDelay: number
  numlock: boolean
  /** Teclado en pantalla; lo aplica tecladoVirtual.ts, no Hyprland. */
  tecladoVirtual: boolean
  followMouse: number
  /** 0 conserva el puntero; 2 lo lleva a la última ventana del monitor. */
  warpCambioMonitor: 0 | 2
  tamanoCursor: number
  /** Tema de puntero, o "" = no fijar ninguno (ver DEFAULT_DEVICE_SETTINGS). */
  temaCursor: string
  sensitivity: number
  accelProfile: "adaptive" | "flat"
  forceNoAccel: boolean
  leftHanded: boolean
  mouseNaturalScroll: boolean
  mouseScrollFactor: number
  touchpadNaturalScroll: boolean
  touchpadScrollFactor: number
  tapToClick: boolean
  tapButtonMap: "lrm" | "lmr"
  disableWhileTyping: boolean
  clickfinger: boolean
  middleEmulation: boolean
  dragLock: boolean
}

// `temaCursor: ""` significa "no fijar tema", no "usar uno de fábrica". Es el
// mismo criterio que el `locale` de gigishell/env.lua: con la clave ausente no se
// emite ningún hl.env y manda lo que traiga la sesión. Poner aquí un nombre
// concreto cambiaría el puntero de una máquina que nunca ha tocado el ajuste —
// y encima nombraría un tema que puede no existir en ella.
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  kbLayout: "es", kbVariant: "", repeatRate: 25, repeatDelay: 600,
  numlock: true, tecladoVirtual: false, followMouse: 1, warpCambioMonitor: 0, tamanoCursor: 24, temaCursor: "",
  sensitivity: 0, accelProfile: "adaptive", forceNoAccel: false,
  leftHanded: false, mouseNaturalScroll: false, mouseScrollFactor: 1,
  touchpadNaturalScroll: true, touchpadScrollFactor: 0.4,
  tapToClick: true, tapButtonMap: "lrm", disableWhileTyping: true,
  clickfinger: false, middleEmulation: false, dragLock: false,
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

// Variantes que ofrece Ajustes y las distribuciones de XKB que las tienen
// (/usr/share/X11/xkb/rules/evdev.lst). Una pareja que XKB no conoce —`es` con
// `colemak`— no la rechaza nadie antes de Hyprland: el `hl.config` falla con
// "Invalid keyboard layout passed" y el aviso rojo se queda en pantalla aunque
// luego se elija una variante válida (solo lo quita una recarga). Por eso la
// pareja se valida aquí, en el único sitio por el que pasa todo lo que se guarda,
// y la UI solo enseña las variantes de la distribución elegida.
export const VARIANTES_POR_DISTRIBUCION: Record<string, readonly string[]> = {
  es: ["nodeadkeys", "dvorak"],
  latam: ["nodeadkeys", "dvorak", "colemak"],
  us: ["dvorak", "colemak"],
  gb: ["dvorak", "colemak"],
  fr: ["nodeadkeys", "dvorak"],
  de: ["nodeadkeys", "dvorak"],
  pt: ["nodeadkeys"],
  it: ["nodeadkeys"],
}

/** "" (predeterminada) siempre vale; una distribución fuera de la tabla se deja pasar sin filtrar. */
export function varianteValida(distribucion: string, variante: string): boolean {
  const lista = VARIANTES_POR_DISTRIBUCION[distribucion]
  return variante === "" || !lista || lista.includes(variante)
}

const booleano = (valor: unknown, porDefecto: boolean) => typeof valor === "boolean" ? valor : porDefecto

export function normalizarDispositivos(raw: Record<string, unknown> = {}): DeviceSettings {
  const d = DEFAULT_DEVICE_SETTINGS
  const kbLayout = typeof raw.kbLayout === "string" && raw.kbLayout.trim() ? raw.kbLayout.trim() : d.kbLayout
  const kbVariant = typeof raw.kbVariant === "string" ? raw.kbVariant.trim() : d.kbVariant
  return {
    ...d,
    numlock: booleano(raw.numlock, d.numlock),
    leftHanded: booleano(raw.leftHanded, d.leftHanded),
    forceNoAccel: booleano(raw.forceNoAccel, d.forceNoAccel),
    mouseNaturalScroll: booleano(raw.mouseNaturalScroll, d.mouseNaturalScroll),
    touchpadNaturalScroll: booleano(raw.touchpadNaturalScroll, d.touchpadNaturalScroll),
    tapToClick: booleano(raw.tapToClick, d.tapToClick),
    disableWhileTyping: booleano(raw.disableWhileTyping, d.disableWhileTyping),
    clickfinger: booleano(raw.clickfinger, d.clickfinger),
    middleEmulation: booleano(raw.middleEmulation, d.middleEmulation),
    dragLock: booleano(raw.dragLock, d.dragLock),
    kbLayout,
    // Al cambiar a una distribución que no tiene la variante guardada, vuelve a la predeterminada.
    kbVariant: varianteValida(kbLayout, kbVariant) ? kbVariant : d.kbVariant,
    repeatRate: Math.round(clamp(raw.repeatRate, 1, 100, d.repeatRate)),
    repeatDelay: Math.round(clamp(raw.repeatDelay, 100, 2000, d.repeatDelay)),
    tecladoVirtual: raw.tecladoVirtual === true,
    followMouse: Math.round(clamp(raw.followMouse, 0, 3, d.followMouse)),
    warpCambioMonitor: raw.warpCambioMonitor === 2 ? 2 : 0,
    tamanoCursor: Math.round(clamp(raw.tamanoCursor, 16, 64, d.tamanoCursor)),
    // El nombre acaba en `hyprctl setcursor` y en un literal Lua de hl.env(), así
    // que se valida aquí una vez en vez de escaparlo en cada punto de uso. NO se
    // comprueba que el tema exista: un devices.json traído de otra máquina debe
    // conservar la elección aunque ese tema todavía no esté instalado.
    temaCursor: typeof raw.temaCursor === "string" && NOMBRE_TEMA_VALIDO.test(raw.temaCursor.trim())
      ? raw.temaCursor.trim() : d.temaCursor,
    sensitivity: clamp(raw.sensitivity, -1, 1, d.sensitivity),
    mouseScrollFactor: clamp(raw.mouseScrollFactor, 0.1, 5, d.mouseScrollFactor),
    touchpadScrollFactor: clamp(raw.touchpadScrollFactor, 0.1, 5, d.touchpadScrollFactor),
    accelProfile: raw.accelProfile === "flat" ? "flat" : "adaptive",
    tapButtonMap: raw.tapButtonMap === "lmr" ? "lmr" : "lrm",
  }
}
