import { execAsync } from "ags/process"
import GLib from "gi://GLib"

const ETIQUETA = "apps-predeterminadas"
let temporizadorSycoca: number | null = null

async function reconstruirCacheKde() {
  try { await execAsync(["kbuildsycoca6"]) }
  catch (error) { console.error(`[${ETIQUETA}] kbuildsycoca6 falló:`, error) }
}

/** Agrupa las escrituras MIME para que Dolphin vea juntas las asociaciones nuevas. */
export function programarRefrescoAsociacionesKde() {
  if (!GLib.find_program_in_path("kbuildsycoca6")) return
  if (temporizadorSycoca !== null) GLib.source_remove(temporizadorSycoca)
  temporizadorSycoca = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
    temporizadorSycoca = null
    void reconstruirCacheKde()
    return GLib.SOURCE_REMOVE
  })
}

/** Actualiza «Abrir terminal aquí» en Dolphin y otras aplicaciones KDE. */
export async function sincronizarTerminalKde(id: string, comando: string) {
  if (!GLib.find_program_in_path("kwriteconfig6")) return
  const base = ["kwriteconfig6", "--file", "kdeglobals", "--group", "General", "--key"]
  try {
    await execAsync([...base, "TerminalApplication", comando])
    await execAsync([...base, "TerminalService", id])
  } catch (error) {
    console.error(`[${ETIQUETA}] kwriteconfig6 falló:`, error)
  }
}
