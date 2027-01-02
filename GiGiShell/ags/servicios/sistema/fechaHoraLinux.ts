import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"
import { crearEspera } from "../../utilidades/espera.ts"
import { notificarCambioReloj } from "./cambiosReloj.ts"

function sh(script: string): Promise<string> {
  return ejecutar(["bash", "-c", script]).then(o => o.trim()).catch(() => "")
}

function readFile(path: string): string {
  try {
    const [ok, bytes] = GLib.file_get_contents(path)
    return ok ? new TextDecoder().decode(bytes) : ""
  } catch (_) { return "" }
}

export interface DateTimeSnapshot {
  locale: string           // LANG efectivo, p. ej. "es_ES.UTF-8"
  timezone: string         // "Europe/Madrid"
  ntp: boolean             // sincronización automática por NTP
  geoclueAvailable: boolean
  geoclueBlocked: boolean  // true = las apps NO pueden leer la ubicación
}

export async function leerFechaHora(localeElegido: string): Promise<DateTimeSnapshot> {
  const [tz, ntp, geocluePath, geoclueMasked] = await Promise.all([
    sh("timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null"),
    sh("timedatectl show -p NTP --value 2>/dev/null"),
    sh("{ command -v geoclue >/dev/null 2>&1 || systemctl list-unit-files geoclue.service 2>/dev/null | grep -q geoclue; } && echo yes"),
    sh("systemctl is-enabled geoclue.service 2>/dev/null"),
  ])
  const locale = localeElegido || GLib.getenv("LANG") || (await sh("localectl status 2>/dev/null | sed -nE 's/.*LANG=([^ ]+).*/\\1/p'")) || "C"
  const geoclueAvailable = geocluePath === "yes"
  return {
    locale,
    timezone: tz,
    ntp: ntp === "yes",
    geoclueAvailable,
    geoclueBlocked: geoclueAvailable && geoclueMasked === "masked",
  }
}

export function listLocales(): Promise<string[]> {
  const raw = readFile("/usr/share/i18n/SUPPORTED")
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of raw.split("\n")) {
    const [name, codificacion] = line.trim().split(/\s+/)
    // Lo decide la codificación y no el sufijo: `en_IN` o `ar_IN` son UTF-8 sin decirlo en el
    // nombre. Fuera las variantes @… y lo que no lleva país.
    if (codificacion !== "UTF-8" || !/^[a-z]{2,3}_[A-Z]{2}(\.UTF-8)?$/.test(name)) continue
    if (!seen.has(name)) { seen.add(name); out.push(name) }
  }
  if (out.length) return Promise.resolve(out.sort())
  // Fallback (sistemas sin el catálogo): al menos las ya generadas.
  return sh("locale -a 2>/dev/null").then(r => r.split("\n")
    .map(l => l.trim()).filter(l => /utf-?8$/i.test(l) && l.includes("_"))
    .map(l => l.replace(/utf-?8$/i, "UTF-8")).sort())
}

// "es_ES.UTF-8" y "es_ES.utf8" son el mismo locale con distinta forma.
function normalizeLocaleName(s: string): string {
  return s.trim().toLowerCase().replace(/utf-?8/, "utf8")
}

export function listTimezones(): Promise<string[]> {
  return sh("timedatectl list-timezones 2>/dev/null").then(r => r.split("\n").map(s => s.trim()).filter(Boolean))
}

export async function localeGenerado(locale: string) {
  const instalados = (await sh("locale -a 2>/dev/null")).split("\n").map(normalizeLocaleName)
  return instalados.includes(normalizeLocaleName(locale))
}

export function generarLocale(locale: string) {
  const line = `${locale} UTF-8`
  // Descomenta la línea en locale.gen (o la añade) y regenera. Las de glibc acaban en espacios.
  const script =
    `L=${shellQuote(line)}; ` +
    `if grep -qE "^#$L *\\$" /etc/locale.gen; then sed -i -E "s|^#($L) *\\$|\\1|" /etc/locale.gen; ` +
    `elif ! grep -qE "^$L *\\$" /etc/locale.gen; then printf '%s\\n' "$L" >> /etc/locale.gen; fi; ` +
    `locale-gen`
  return ejecutar(["pkexec", "bash", "-c", script])
}

// Comilla simple segura para incrustar un valor en un script bash.
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}


async function ajustarReloj(accion: string, valor: string) {
  const salida = await ejecutar(["timedatectl", accion, valor])
  notificarCambioReloj()
  return salida
}

export const fijarZonaHoraria = (zona: string) => ajustarReloj("set-timezone", zona)
export const fijarHoraManual = (hora: string) => ajustarReloj("set-time", hora)

const esperaNtp = crearEspera()
const MARGEN_NTP_MS = 5_000

export async function fijarNtp(activo: boolean) {
  const salida = await ejecutar(["timedatectl", "set-ntp", activo ? "true" : "false"])
  // `timedatectl` vuelve antes de que el servicio sincronice: notificar ya leería la hora vieja.
  if (activo) esperaNtp.programar(MARGEN_NTP_MS, notificarCambioReloj)
  else esperaNtp.cancelar()
  return salida
}

export function cambiarBloqueoGeoclue(bloqueado: boolean) {
  const comando = bloqueado ? "systemctl mask --now geoclue.service" : "systemctl unmask geoclue.service"
  return ejecutar(["pkexec", "bash", "-c", comando])
}
