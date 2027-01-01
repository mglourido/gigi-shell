// Revisión manual de actualizaciones (Ajustes > Actualizaciones). Nada corre hasta que el usuario
// pulsa. El estado vive en el módulo y no en la sección porque al actualizar se cierra Ajustes
// (taparía la terminal) y la sección se desmonta con la revisión todavía por repetir.
import GLib from "gi://GLib"
import { createState } from "ags"
import { execAsync } from "ags/process"
import { setSettingsPanelVisible } from "../../estado/shell"
import { abrirEnTerminal } from "../../utilidades/abrirTerminal"
import { RAIZ_REPO } from "../../utilidades/rutas"
import { interpretarRevision, type RevisionActualizaciones } from "./revisionActualizacionesDatos"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

const SCRIPT = rutaScriptHypr("updates-monitor.sh")
export const INSTALADOR = GLib.shell_quote(`${RAIZ_REPO}/install.sh`)

export type FaseActualizaciones = "reposo" | "buscando" | "actualizando"
export type FalloActualizaciones = "" | "revision" | "terminal"

export const [revision, setRevision] = createState<RevisionActualizaciones | null>(null)
export const [fase, setFase] = createState<FaseActualizaciones>("reposo")
export const [fallo, setFallo] = createState<FalloActualizaciones>("")

async function revisar() {
  setFase("buscando")
  try {
    setRevision(interpretarRevision(await execAsync(["bash", SCRIPT, "--revisar"])))
  } catch (e) {
    console.error("[actualizaciones] falló la revisión:", e)
    // Lo que hubiera ya no es de fiar: mejor «no se pudo» que una lista vieja.
    setRevision(null)
    setFallo("revision")
  } finally {
    setFase("reposo")
  }
}

export async function buscarActualizaciones() {
  if (fase.get() !== "reposo") return
  setFallo("")
  await revisar()
}

/** Ejecuta `comando` en la terminal predeterminada y, cuando se cierra, vuelve a revisar. */
export async function actualizar(comando: string) {
  if (!comando || fase.get() !== "reposo") return
  setFallo("")
  setFase("actualizando")
  setSettingsPanelVisible(false)
  try {
    await abrirEnTerminal(comando, "actualizaciones")
  } catch (_) {
    setFallo("terminal")
  }
  await revisar()
}
