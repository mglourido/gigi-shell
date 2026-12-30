// modulos/ajustes/fecha-idioma/fechaHora.ts
//
// Lógica de la sección "Región, fecha y hora" (SeccionFechaIdioma.tsx). Mantiene
// separada la parte de sistema (comandos, ficheros) de la vista JSX.
//
// Qué toca y con qué privilegios:
//   · Idioma del sistema (LANG)  → clave `locale` de ~/.config/gigishell/datetime.json,
//     que lee el config de Hyprland (gigishell/env.lua) y convierte en `hl.env(...)`.
//     SIN contraseña; se aplica al reiniciar la sesión (igual que hace KDE).
//   · Zona horaria y NTP         → timedatectl. Pide contraseña vía polkit
//     (hyprpolkitagent), como cualquier ajuste de reloj del sistema.
//   · Ubicación (privacidad)     → enmascara/activa el servicio GeoClue para que
//     otras apps puedan o no leer tu ubicación (polkit). Si GeoClue no está
//     instalado, se cae a un flag local que respetan los widgets de GiGiShell.
//   · Ubicación (dato)           → automática por IP o manual por ciudad; se
//     guarda en ~/.config/gigishell/datetime.json y alimenta la zona horaria auto.
//
// El teclado (distribución/variante) NO se gestiona aquí: es propiedad de
// servicios/dispositivos/service.ts (deviceSettings). La vista reutiliza ese servicio
// para no tener dos escritores del mismo devices.json.

import { createState } from "ags"
import { withPrivilegedPrompt } from "../../../estado/shell"
import { readPrefs, writePrefs, type LocationData, type LocationPrefs, type LocationSource } from "../../../servicios/almacenamiento/preferenciasFecha"
import {
  leerFechaHora, localeGenerado, generarLocale, fijarZonaHoraria, fijarNtp, fijarHoraManual,
  cambiarBloqueoGeoclue, type DateTimeSnapshot,
} from "../../../servicios/sistema/fechaHoraLinux"
import { buscarCiudad, consultarUbicacionPorIp, type CityResult } from "../../../servicios/red/geolocalizacion"

export type { LocationData, LocationPrefs, LocationSource, CityResult, DateTimeSnapshot }
export { listLocales, listTimezones } from "../../../servicios/sistema/fechaHoraLinux"

// El estado inicial NO puede decir "permitida" a ciegas: `refresh()` es async
// (dos forks de systemctl) y la sección se construye antes de que conteste, así
// que un `geoclueBlocked: false` fijo pintaba el interruptor ENCENDIDO durante
// el primer frame aunque la ubicación estuviera bloqueada. Se siembra con la
// intención del usuario ya persistida, que es lo mejor que se sabe sin forkear.
const INITIAL_PREFS = readPrefs()
const EMPTY_SNAPSHOT: DateTimeSnapshot = {
  locale: "", timezone: "", ntp: false,
  geoclueAvailable: false, geoclueBlocked: !INITIAL_PREFS.locationAllowed,
}

// ── Estado reactivo ───────────────────────────────────────────────────────────
const [snapshot, _setSnapshot] = createState<DateTimeSnapshot>(EMPTY_SNAPSHOT)
const [prefs, _setPrefs] = createState<LocationPrefs>(INITIAL_PREFS)
// true mientras corre un comando que pide contraseña / red, para que la UI
// pueda mostrar un estado ocupado y evitar dobles clics.
const [busy, _setBusy] = createState(false)
export { snapshot, prefs, busy }

function mutatePrefs(patch: Partial<LocationPrefs>) {
  const next = { ...prefs.get(), ...patch }
  _setPrefs(next)
  writePrefs(next)
}

export async function refresh() {
  const datos = await leerFechaHora(prefs.get().locale)
  _setSnapshot({ ...datos, geoclueBlocked: datos.geoclueBlocked || !prefs.get().locationAllowed })
}

// ── Idioma del sistema ──────────────────────────────────────────────────────────
// Dos partes:
//   1. Guardar el locale en datetime.json (SIN contraseña). Lo lee el config de
//      Hyprland (gigishell/env.lua), que emite el `hl.env("LANG"/"LC_ALL", …)`; la
//      sesión lo recoge al reiniciarse, como hace KDE. Antes esto reescribía un
//      bloque entre marcadores DENTRO de gigishell/env.lua, que está versionado —
//      estado de máquina ensuciando git, y un marcador tocado a mano dejaba el
//      bloque huérfano y AGS añadía otro debajo.
//   2. Asegurar que el locale está GENERADO para que las apps puedan usarlo. Si
//      no aparece en `locale -a`, lo añadimos a /etc/locale.gen y corremos
//      locale-gen (esto sí pide contraseña vía polkit). Sin este paso, elegir un
//      idioma no generado no tendría efecto en las aplicaciones.
export async function applyLocale(lang: string) {
  const clean = lang.trim()
  if (!clean) return
  mutatePrefs({ locale: clean })
  _setSnapshot({ ...snapshot.get(), locale: clean })
  if (!(await localeGenerado(clean))) {
    await withBusy(() => generarLocale(clean).catch(error => console.error("[datetime] locale-gen:", error)))
  }
}

// ── Zona horaria y NTP (piden contraseña vía polkit) ────────────────────────────
// Todo lo que pasa por aquí escala privilegios (pkexec o timedatectl), así que
// va envuelto en withPrivilegedPrompt: aparta la ventana de Ajustes para que el
// diálogo de polkit no quede tapado debajo de su capa OVERLAY.
async function withBusy<T>(fn: () => Promise<T>): Promise<T> {
  _setBusy(true)
  try { return await withPrivilegedPrompt(fn) } finally { _setBusy(false); await refresh() }
}

export function applyTimezone(tz: string) {
  const clean = tz.trim()
  if (!clean) return Promise.resolve()
  return withBusy(() => fijarZonaHoraria(clean).catch(e => { console.error("[datetime] set-timezone:", e) }))
}

export function setNtp(on: boolean) {
  return withBusy(() => fijarNtp(on).catch(e => { console.error("[datetime] set-ntp:", e) }))
}

// Ajuste manual de la hora (solo tiene sentido con NTP desactivado).
// value: "YYYY-MM-DD HH:MM:SS"
export function setManualTime(value: string) {
  const clean = value.trim()
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(clean)) return Promise.resolve()
  const full = clean.length === 16 ? `${clean}:00` : clean
  return withBusy(() => fijarHoraManual(full).catch(e => { console.error("[datetime] set-time:", e) }))
}

// ── Privacidad de ubicación ─────────────────────────────────────────────────────
// blocked=true → las apps NO pueden leer la ubicación. Con GeoClue instalado se
// enmascara el servicio (polkit). Sin GeoClue, se guarda un flag local.
export async function setLocationBlocked(blocked: boolean) {
  // La intención del usuario se persiste SIEMPRE, haya GeoClue o no: es el flag
  // que leen los widgets de GiGiShell y el que siembra el estado inicial. Antes
  // solo se escribía en la rama sin GeoClue, así que con GeoClue instalado el
  // disco decía "permitida" con la UI diciendo "bloqueada".
  mutatePrefs({ locationAllowed: !blocked })
  // Bloquear tiene que NOTARSE: se olvida la ubicación guardada, que si no se
  // quedaba en pantalla ("Madrid, España") con el interruptor apagado.
  if (blocked) mutatePrefs({ location: { name: "", latitude: null, longitude: null, timezone: "" } })
  _setSnapshot({ ...snapshot.get(), geoclueBlocked: blocked })

  if (!snapshot.get().geoclueAvailable) return

  await withBusy(() => cambiarBloqueoGeoclue(blocked).catch(e => {
    // pkexec cancelado o fallido: la intención local se revierte para no dejar
    // la UI afirmando un bloqueo del sistema que no llegó a aplicarse.
    console.error("[datetime] geoclue:", e)
    mutatePrefs({ locationAllowed: blocked })  // restaura el valor anterior (el opuesto al pedido)
  }))
  // Al desbloquear, repuebla la ubicación en el acto en vez de dejar
  // "Sin determinar" hasta que alguien pulse Actualizar.
  if (!blocked && prefs.get().source === "auto") void refreshAutoLocation()
}

// ── Ubicación (dato) ────────────────────────────────────────────────────────────
export function setLocationSource(source: LocationSource) {
  mutatePrefs({ source })
  if (source === "auto") void refreshAutoLocation()
}

// Geolocalización aproximada por IP (sin clave, sin GPS). Respeta el bloqueo.
export async function refreshAutoLocation(): Promise<LocationData | null> {
  if (snapshot.get().geoclueBlocked || !prefs.get().locationAllowed) return null
  _setBusy(true)
  try {
    const data = await consultarUbicacionPorIp()
    if (!data || !prefs.get().locationAllowed || prefs.get().source !== "auto") return null
    mutatePrefs({ location: data })
    if (prefs.get().autoTimezone && data.timezone) await applyTimezone(data.timezone)
    return data
  } catch (_) { return null }
  finally { _setBusy(false) }
}

// Búsqueda de ciudad para el modo manual (open-meteo, sin clave).
export function searchCity(query: string) {
  return buscarCiudad(query)
}

export function setManualLocation(city: CityResult) {
  // El bloqueo cubre TODA la ubicación, no solo la automática por IP: sin esto
  // se podía buscar una ciudad y verla en pantalla con el interruptor apagado.
  if (snapshot.get().geoclueBlocked) return
  const data: LocationData = {
    name: city.name, latitude: city.latitude, longitude: city.longitude, timezone: city.timezone,
  }
  mutatePrefs({ source: "manual", location: data })
  if (prefs.get().autoTimezone && data.timezone) void applyTimezone(data.timezone)
}

export function setAutoTimezone(on: boolean) {
  mutatePrefs({ autoTimezone: on })
  if (on) {
    const loc = prefs.get().location
    if (loc.timezone) void applyTimezone(loc.timezone)
    else if (prefs.get().source === "auto") void refreshAutoLocation()
  }
}
