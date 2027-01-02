// Preferencia y formato de lanzamiento del terminal. La capa de MIME no necesita conocer XDG,
// KDE ni cómo interpretar las claves X-TerminalArg* de cada archivo .desktop.
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { cargarJson, saveJsonAsync } from "../almacenamiento/json"
import { rutaConfig, rutaXdgConfig } from "../almacenamiento/rutas.ts"
import { sanearComando } from "./appsInicioModelo"
import { sincronizarTerminalKde } from "./integracionKde"
import type { AppCandidata } from "./appsPredeterminadas.modelo"

const ETIQUETA = "apps-predeterminadas"
const RUTA = rutaConfig("apps-predeterminadas.json")
const VERSION = 1
const TERMINAL_POR_DEFECTO = "kitty.desktop"

let terminalElegida: string | null = null

function aCandidata(app: Gio.AppInfo): AppCandidata {
  return {
    id: app.get_id() ?? "",
    nombre: app.get_display_name() || app.get_name() || app.get_id() || "",
    icono: app.get_icon()?.to_string() ?? "",
  }
}

function categoriasDe(app: Gio.AppInfo): string {
  return (app as unknown as { get_categories?: () => string | null }).get_categories?.() ?? ""
}

function terminalesInstaladas(): Gio.AppInfo[] {
  return (Gio.AppInfo.get_all() as Gio.AppInfo[])
    .filter((a) => a.should_show() && categoriasDe(a).split(";").includes("TerminalEmulator"))
}

export function candidatasTerminal(): AppCandidata[] {
  return terminalesInstaladas().map(aCandidata).sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/** La guardada si sigue instalada; si no, kitty (lo que ya lanzaba SUPER+Q); si no, la primera. */
function appTerminalActual(): Gio.AppInfo | null {
  const instaladas = terminalesInstaladas()
  terminalElegida ??= cargarJson<{ terminal?: { id?: string } }>(RUTA, {}, ETIQUETA).terminal?.id ?? null
  return instaladas.find((a) => a.get_id() === terminalElegida)
    ?? instaladas.find((a) => a.get_id() === TERMINAL_POR_DEFECTO)
    ?? instaladas[0]
    ?? null
}

export function actualTerminal(): AppCandidata | null {
  const app = appTerminalActual()
  return app ? aCandidata(app) : null
}

export interface LanzadorTerminal {
  /** Comando del terminal (`Exec` sin códigos de campo), ya partido en argumentos. */
  argv: string[]
  /** `X-TerminalArgExec`: separa el terminal de lo que ejecuta. */
  argExec: string
  /** `X-TerminalArgHold`: bandera para mantener la ventana abierta, si existe. */
  argHold: string
}

/** Lee el contrato xdg-terminal-exec y las claves de ejecución declaradas por el `.desktop`. */
export function lanzadorTerminal(): LanzadorTerminal | null {
  const app = appTerminalActual()
  if (!app) return null
  try {
    const [ok, argv] = GLib.shell_parse_argv(sanearComando(app.get_commandline() ?? ""))
    if (!ok || !argv.length || !GLib.find_program_in_path(argv[0])) return null
    const leer = (clave: string) =>
      (app as unknown as { get_string?: (k: string) => string | null }).get_string?.(clave)?.trim() ?? ""
    return { argv, argExec: leer("X-TerminalArgExec") || "-e", argHold: leer("X-TerminalArgHold") }
  } catch (e) {
    console.error(`[${ETIQUETA}] no se pudo leer el lanzador del terminal:`, e)
    return null
  }
}

/** Antepone `id` a ~/.config/xdg-terminals.list conservando el resto del orden. */
function anteponerEnListaTerminales(id: string) {
  const ruta = rutaXdgConfig("xdg-terminals.list")
  let lineas: string[] = []
  try {
    if (GLib.file_test(ruta, GLib.FileTest.EXISTS)) {
      const [, contenido] = GLib.file_get_contents(ruta)
      lineas = new TextDecoder().decode(contenido).split("\n").map((l) => l.trim()).filter(Boolean)
    }
    GLib.file_set_contents(ruta, [id, ...lineas.filter((l) => l !== id)].join("\n") + "\n")
  } catch (e) {
    console.error(`[${ETIQUETA}] no se pudo escribir ${ruta}:`, e)
  }
}

export function fijarTerminal(idApp: string): boolean {
  const app = terminalesInstaladas().find((a) => a.get_id() === idApp)
  const comando = app ? sanearComando(app.get_commandline() ?? "") : ""
  if (!app || !comando) return false

  terminalElegida = idApp
  saveJsonAsync(RUTA, { version: VERSION, terminal: { id: idApp, comando } }, ETIQUETA)
  anteponerEnListaTerminales(idApp)
  void sincronizarTerminalKde(idApp, comando)
  return true
}
