// Auto-heals favoritos cuyo binario se movió o se reinstaló con otro nombre
// (rolling releases, un `-bin`/`-git` cambiado por el estable…). Se ejecuta
// al arrancar (`favorites.ts`) y al fallar un lanzamiento.

import type Gio from "gi://Gio"
import GLib from "gi://GLib"
import GioUnix from "gi://GioUnix"
import type { FavoriteApp } from "./favorites"
import { getAppInfos } from "../../../servicios/aplicaciones/catalogoInstaladas"
import { limpiarExec } from "./ejecutables.modelo.ts"

// ── Helpers ───────────────────────────────────────────────────────────────────

// Lanzadores genéricos: el programa real va en sus argumentos.
const ENVOLTORIOS = new Set(["flatpak", "env", "bash", "sh", "zsh"])

/** Primera palabra de un `Exec`, tal cual está escrita: entre comillas puede llevar espacios. */
const primeraPalabra = (exec: string) => exec.trim().match(/^"[^"]*"|^'[^']*'|^\S+/)?.[0] ?? ""

const sinComillas = (palabra: string) => palabra.replace(/^(["'])(.*)\1$/, "$2")

/** El programa como lo nombra el `Exec`, con su ruta si la trae. */
const programaDe = (exec: string) => sinComillas(primeraPalabra(exec))

export function extractBin(exec: string): string {
  // "code --new-window" → "code"   '"/opt/My App/app" -x' → "app"
  const programa = programaDe(exec)
  return programa.split("/").pop() || programa
}

/** ¿Está el programa? Como lo nombra el `Exec` (una ruta fuera del `PATH` vale) o por su nombre. */
function estaInstalado(exec: string): boolean {
  return !!GLib.find_program_in_path(programaDe(exec)) || !!GLib.find_program_in_path(extractBin(exec))
}

/** Lo que se lanza de un favorito: el `Exec` de su `.desktop`; lo guardado solo si no lo hay. */
export function comandoDeFavorito(app: FavoriteApp): string {
  let exec = ""
  try {
    exec = GioUnix.DesktopAppInfo.new(app.id)?.get_commandline() ?? ""
  } catch (_) {
    // GJS antiguo lanza en vez de devolver null
  }
  return limpiarExec(exec) || app.exec
}

/** Dónde puede estar la config de una app. Un envoltorio (`flatpak`, `env`…) no dice nada de ella. */
export function rutasDeConfig(execName: string, appId: string, casa: string, config: string): string[] {
  const bin = extractBin(execName)
  const propio = ENVOLTORIOS.has(bin) ? "" : bin
  const corto = appId.replace(/\.desktop$/, "").split(".").pop() ?? ""
  return [
    propio && `${config}/${propio}`,
    corto && `${config}/${corto}`,
    propio && `${casa}/.${propio}`,
  ].filter(Boolean)
}

// Session-level cache — avoids repeated PATH scans per rebuild
const _exists = new Map<string, boolean>()

export function checkExecExists(exec: string): boolean {
  // Por el programa entero: dos rutas con el mismo nombre no son el mismo programa.
  const programa = programaDe(exec)
  if (_exists.has(programa)) return _exists.get(programa)!
  // flatpak/env/bash wrappers are always "available" — the real binary is inside
  const result = ENVOLTORIOS.has(extractBin(exec)) || estaInstalado(exec)
  _exists.set(programa, result)
  return result
}

export function invalidateCache(exec: string) {
  _exists.delete(programaDe(exec))
}

// ── Alternative finder ────────────────────────────────────────────────────────

const SUFFIXES = ["-bin", "-git", "-appimage", "-nightly", "-stable", "-latest", "-beta", "-dev", "-release"]
const PREFIXES = ["", "app-"]

function tryVariants(bin: string): string | null {
  for (const pre of PREFIXES) {
    for (const suf of SUFFIXES) {
      const candidate = `${pre}${bin}${suf}`
      if (GLib.find_program_in_path(candidate)) return candidate
    }
  }
  // Also try without separators: "code" → "vscode" if one contains the other
  const stripped = bin.replace(/[-_]/g, "")
  for (const pre of PREFIXES) {
    for (const suf of SUFFIXES) {
      const candidate = `${pre}${stripped}${suf}`
      if (candidate !== bin && GLib.find_program_in_path(candidate)) return candidate
    }
  }
  return null
}

function scoreGioApp(app: Gio.AppInfo, origBin: string): number {
  const exec = extractBin(app.get_commandline() ?? "").toLowerCase()
  const name = (app.get_name() ?? "").toLowerCase()
  const orig = origBin.toLowerCase()

  // Ni un envoltorio ni un `.desktop` sin `Exec` sustituyen a un programa: «flameshot»
  // contiene «sh», y el favorito quedaba reescrito a `sh` en favorites.json.
  if (!exec || ENVOLTORIOS.has(exec)) return 0

  if (exec === orig)              return 100
  if (exec.startsWith(orig))     return  80
  if (orig.startsWith(exec))     return  70
  if (exec.includes(orig))       return  50
  if (orig.includes(exec))       return  45
  if (name.includes(orig))       return  30
  return 0
}

/** `exec` con otro programa y los mismos argumentos. */
const conPrograma = (exec: string, programa: string) => programa + exec.trim().slice(primeraPalabra(exec).length)

function findInGioApps(origBin: string): string | null {
  let bestExec = ""
  let bestScore = 0

  for (const app of getAppInfos()) {
    const s = scoreGioApp(app, origBin)
    if (s > bestScore) {
      bestScore = s
      bestExec = extractBin(app.get_commandline() ?? "")
    }
  }

  return bestScore >= 30 ? bestExec : null
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface ResolveResult {
  exec: string        // resolved exec (may differ from original)
  changed: boolean    // true if we found a different binary
  available: boolean  // false if nothing was found
}

export function resolveExec(app: FavoriteApp): ResolveResult {
  const orig = app.exec
  const bin  = extractBin(orig)

  // 1. Already OK
  if (estaInstalado(orig)) {
    return { exec: orig, changed: false, available: true }
  }

  // 2. Try suffix/prefix variants
  const variant = tryVariants(bin)
  if (variant) {
    // Replace just the binary part in the original exec string
    const newExec = conPrograma(orig, variant)
    _exists.set(variant, true)
    return { exec: newExec, changed: true, available: true }
  }

  // 3. Scan installed apps for similar match (slower path)
  const gioExec = findInGioApps(bin)
  if (gioExec) {
    const newExec = conPrograma(orig, gioExec)
    _exists.set(gioExec, true)
    return { exec: newExec, changed: true, available: true }
  }

  return { exec: orig, changed: false, available: false }
}

/**
 * Validates all favorites, updating execs that have moved.
 * Returns the (possibly updated) list and whether anything changed.
 */
export function validateFavorites(apps: FavoriteApp[]): {
  list: FavoriteApp[]
  anyChanged: boolean
} {
  let anyChanged = false
  const list = apps.map(app => {
    const programa = programaDe(app.exec)
    // Fast path: already in cache as available
    if (_exists.get(programa) === true) return app

    const r = resolveExec(app)
    if (!r.available) {
      // Keep the entry but mark in cache as missing
      _exists.set(programa, false)
      return app
    }
    if (r.changed) { anyChanged = true; return { ...app, exec: r.exec } }
    _exists.set(programa, true)
    return app
  })

  return { list, anyChanged }
}
