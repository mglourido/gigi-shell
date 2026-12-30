import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"
import { resolverTemaHyprcursor } from "./cursores"
import type { DeviceSettings } from "./configuracion"

export function aplicarEntrada(patch: Partial<DeviceSettings>, estado: DeviceSettings) {
  const lua = liveConfigLua(patch, estado)
  if (lua) void ejecutar(["hyprctl", "eval", lua]).catch(() => {})
}

// Literal de cadena Lua: kb_layout/kb_variant se interpolan en el `hyprctl eval`
// del aplicado en vivo, y una comilla sin escapar rompería el chunk.
const luaStr = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`

// Aplica puntero en vivo. El tema del ajuste manda; con el ajuste vacío se cae a
// la cadena de siempre (entorno → `default`), que es lo que mantiene el
// comportamiento anterior en una máquina que aún no lo ha elegido. Ese `default`
// solo resuelve porque seguimos su `Inherits` nosotros — libhyprcursor no lo
// hace, y sin nombre resoluble acaba cogiendo un tema cualquiera; ver cursores.ts.
export function aplicarCursor(tamano: number, temaElegido: string) {
  // GTK no sigue `hyprctl setcursor`; GSettings cubre GTK y persiste por su lado.
  ejecutar(["gsettings", "set", "org.gnome.desktop.interface", "cursor-size", String(tamano)]).catch(() => {})

  const candidatos = [temaElegido, GLib.getenv("HYPRCURSOR_THEME"), GLib.getenv("XCURSOR_THEME"), "default"]
  const tema = candidatos.reduce<string | null>((encontrado, candidato) =>
    encontrado ?? resolverTemaHyprcursor(candidato ?? ""), null)

  // HL.ConfigOpt no tiene sección env: las variables van por hl.env(). El --batch
  // admite mezclar `eval …` con `setcursor …` separados por " ; " (verificado en
  // 0.56); lo que NO admite es dispatch con sintaxis legacy.
  const comandos = [
    `eval hl.env('XCURSOR_SIZE','${tamano}')`,
    `eval hl.env('HYPRCURSOR_SIZE','${tamano}')`,
  ]
  if (tema) {
    // Las dos variables van al MISMO nombre a propósito: hyprcursor cubre el
    // cursor del compositor y XCursor sigue cubriendo XWayland y los toolkits.
    // hl.env() solo alcanza a los procesos que Hyprland lance a partir de ahora,
    // así que las apps ya abiertas conservan el tema anterior hasta reiniciarse:
    // esto es "a partir de aquí", no un cambio retroactivo de toda la sesión.
    comandos.push(`eval hl.env('XCURSOR_THEME','${tema}')`)
    comandos.push(`eval hl.env('HYPRCURSOR_THEME','${tema}')`)
    comandos.push(`setcursor ${tema} ${tamano}`)
    // GTK tampoco sigue el setcursor para el tema (igual que con el tamaño), y
    // además es de donde lo lee Hyprland al arrancar si cursor:sync_gsettings_theme
    // sigue activo — dejarlo desincronizado revive el tema viejo en el próximo login.
    ejecutar(["gsettings", "set", "org.gnome.desktop.interface", "cursor-theme", tema]).catch(() => {})
  }
  ejecutar(["hyprctl", "--batch", comandos.join(" ; ")]).catch(() => {})
}

// Ruta de cada campo dentro de la tabla de hl.config({ input = … }). Es el mapa
// que era LIVE_KEYWORDS, con el anidamiento explícito (input:touchpad:x →
// {input={touchpad={x=…}}}) y los nombres Lua (tap_to_click, no tap-to-click).
const LIVE_LUA_PATHS: Partial<Record<keyof DeviceSettings, string[]>> = {
  kbLayout: ["kb_layout"], kbVariant: ["kb_variant"], repeatRate: ["repeat_rate"],
  repeatDelay: ["repeat_delay"], numlock: ["numlock_by_default"], followMouse: ["follow_mouse"],
  sensitivity: ["sensitivity"], accelProfile: ["accel_profile"], forceNoAccel: ["force_no_accel"],
  leftHanded: ["left_handed"], mouseNaturalScroll: ["natural_scroll"], mouseScrollFactor: ["scroll_factor"],
  touchpadNaturalScroll: ["touchpad", "natural_scroll"], touchpadScrollFactor: ["touchpad", "scroll_factor"],
  tapToClick: ["touchpad", "tap_to_click"], tapButtonMap: ["touchpad", "tap_button_map"],
  disableWhileTyping: ["touchpad", "disable_while_typing"], clickfinger: ["touchpad", "clickfinger_behavior"],
  middleEmulation: ["touchpad", "middle_button_emulation"], dragLock: ["touchpad", "drag_lock"],
}

function luaValue(value: DeviceSettings[keyof DeviceSettings]): string {
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "number") return String(value)
  return luaStr(value)
}

// `hl.config({ input = {…} })` con SOLO los campos del patch que tienen mapeo,
// anidados donde toca. Devuelve null si el patch no toca nada aplicable en vivo.
function liveConfigLua(patch: Partial<DeviceSettings>, next: DeviceSettings): string | null {
  const input: Record<string, unknown> = {}
  // Distribución y variante viajan SIEMPRE juntas: normalize() puede vaciar la
  // variante al cambiar de distribución, y mandar solo `kb_layout` dejaría a
  // Hyprland con la variante vieja, una pareja que XKB rechaza.
  const claves = Object.keys(patch) as (keyof DeviceSettings)[]
  if (patch.kbLayout !== undefined || patch.kbVariant !== undefined) claves.push("kbLayout", "kbVariant")
  for (const key of claves) {
    const path = LIVE_LUA_PATHS[key]
    if (!path) continue
    let cursor = input
    for (const seg of path.slice(0, -1)) {
      cursor = (cursor[seg] ??= {}) as Record<string, unknown>
    }
    cursor[path[path.length - 1]] = next[key]
  }
  const tabla = (obj: Record<string, unknown>): string =>
    `{ ${Object.entries(obj).map(([k, v]) =>
      `${k} = ${typeof v === "object" && v !== null ? tabla(v as Record<string, unknown>) : luaValue(v as DeviceSettings[keyof DeviceSettings])}`,
    ).join(", ")} }`
  const config: Record<string, unknown> = {}
  if (Object.keys(input).length > 0) config.input = input
  if (patch.warpCambioMonitor !== undefined) config.cursor = { warp_on_monitor_change: next.warpCambioMonitor }
  return Object.keys(config).length > 0 ? `hl.config(${tabla(config)})` : null
}
