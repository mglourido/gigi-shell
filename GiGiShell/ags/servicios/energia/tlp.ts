// servicios/energia/tlp.ts
//
// Servicio de TLP: la configuración "normal" (equilibrada) o "ahorro" (autonomía al
// máximo) y, aparte, el perfil de energía impuesto sobre ella (SAV, AC o automático).
// TLP vive en /etc y aplicarlo (`tlp start`) necesita root,
// así que AGS NO toca /etc directamente: delega en un helper root-owned instalado
// por install.sh (/usr/local/bin/gigishell-tlp-apply), autorizado sin contraseña por
// /etc/sudoers.d/gigishell-tlp SOLO para argumentos fijos. La copia versionada
// vive en ~/GiGiShell/system/tlp/; las de confianza en /etc/gigishell/tlp/, root-owned.
// Ver docs/hyprland-modulos/energia/tlp.md para el porqué de esta separación.
//
// El ayudante anota la configuración en /etc/gigishell/tlp/active y el perfil impuesto en
// /run/gigishell-tlp-perfil. Sin esas anotaciones la configuración es desconocida y GiGiShell
// no tiene registrado ningún perfil impuesto.

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import AstalBattery from "gi://AstalBattery"
import { createState } from "ags"
import type { TlpMode, PerfilTlp } from "./tlpPerfilCalculo"

export type { TlpMode, PerfilTlp }

const HELPER = "/usr/local/bin/gigishell-tlp-apply"
const ACTIVE_FILE = "/etc/gigishell/tlp/active"
const PERFIL_FILE = "/run/gigishell-tlp-perfil"

// Cuándo falla el helper con una instalación anterior a una versión del shell: el helper y la
// regla sudoers solo se actualizan al ejecutar install.sh. Con la regla vieja `sudo -n` responde
// «se requiere contraseña» (que oculta cualquier pista), y con el helper viejo, «uso: …». El
// shell nunca pide sudo por su cuenta: es el instalador quien lo pide, una sola vez.
const AVISO_REINSTALAR = "Si el permiso sudo o el ayudante son de una versión anterior, ejecuta "
  + "`bash ~/GiGiShell/install.sh --sin-paquetes` (pedirá la contraseña una vez)."

function batteryPresent(): boolean {
  try {
    const bat = AstalBattery.get_default()
    return !!(bat && bat.isPresent)
  } catch {
    return false
  }
}

/**
 * ¿Se puede ofrecer el selector? Hace falta TLP instalado, el helper root-owned
 * en su sitio (install.sh lo puso) y una batería real. En un sobremesa sin batería
 * o sin TLP la UI oculta la tarjeta entera, igual que el brillo sin backend DDC.
 */
export const tlpAvailable =
  GLib.find_program_in_path("tlp") !== null &&
  GLib.file_test(HELPER, GLib.FileTest.EXISTS) &&
  batteryPresent()

function leerAnotacion(ruta: string): string {
  try {
    const [ok, content] = GLib.file_get_contents(ruta)
    if (ok) return new TextDecoder().decode(content).trim()
  } catch (_) {}
  return ""
}

function readActiveMode(): TlpMode | null {
  const modo = leerAnotacion(ACTIVE_FILE)
  return modo === "normal" || modo === "ahorro" ? modo : null
}

function leerPerfil(): PerfilTlp {
  const v = leerAnotacion(PERFIL_FILE)
  return v === "sav" || v === "ac" ? v : "auto"
}

export const [tlpMode, _setTlpMode] = createState<TlpMode | null>(readActiveMode())
export const [tlpPerfil, _setTlpPerfil] = createState<PerfilTlp>(leerPerfil())
// Mientras el helper corre, la UI no debe permitir otro cambio (evita carreras
// entre dos órdenes a TLP).
export const [tlpBusy, _setTlpBusy] = createState(false)

function notify(urgency: string, body: string): void {
  try {
    Gio.Subprocess.new(
      ["notify-send", "-a", "Energía", "-u", urgency, "-h", "string:x-gigishell-source:system",
       "-h", "string:x-gigishell-event:energia.perfil-tlp", "Perfil TLP", body],
      Gio.SubprocessFlags.NONE,
    )
  } catch (e) {
    console.error("[tlp] notify falló:", e)
  }
}

/**
 * Ejecuta `sudo -n <helper> <orden>` de forma asíncrona. `-n` evita colgarse pidiendo
 * contraseña: si la regla sudoers no está, falla en el acto en vez de bloquear.
 *
 * El estado se publica ANTES de soltar `tlpBusy`: quien espera a que el helper quede
 * libre decide con lo que ya hay puesto, no con lo anterior.
 */
function ejecutarHelper(orden: TlpMode | PerfilTlp, alTerminar: (ok: boolean, err: string) => void): void {
  _setTlpBusy(true)
  const terminar = (ok: boolean, err: string) => {
    try { alTerminar(ok, err) }
    finally { _setTlpBusy(false) }
  }

  let proc: Gio.Subprocess
  try {
    proc = Gio.Subprocess.new(["sudo", "-n", HELPER, orden], Gio.SubprocessFlags.STDERR_PIPE)
  } catch (e) {
    console.error("[tlp] no se pudo lanzar el helper:", e)
    terminar(false, "")
    return
  }

  proc.communicate_utf8_async(null, null, (p, res) => {
    let ok = false
    let err = ""
    try {
      const [, , stderr] = (p as Gio.Subprocess).communicate_utf8_finish(res)
      ok = (p as Gio.Subprocess).get_successful()
      err = (stderr ?? "").trim()
    } catch (e) {
      console.error("[tlp] no se pudo leer el resultado del helper:", e)
    }
    if (!ok) console.error("[tlp] el helper falló:", err)
    terminar(ok, err)
  })
}

/** Cambia la configuración activa; `tlpMode` solo la publica si el helper sale con éxito. */
export function aplicarConfiguracionTlp(mode: TlpMode, alTerminar: (ok: boolean) => void): void {
  if (!tlpAvailable) return
  if (tlpBusy.get()) return
  if (mode === tlpMode.get()) {
    alTerminar(true)
    return
  }

  ejecutarHelper(mode, (ok, err) => {
    // Ante un fallo, conservamos lo que confirme la anotación del ayudante.
    _setTlpMode(ok ? mode : readActiveMode())
    // El `tlp start` del helper deshace el perfil impuesto, haya salido bien o no.
    _setTlpPerfil(leerPerfil())
    alTerminar(ok)
    if (!ok) {
      notify("critical", `No se pudo aplicar el perfil «${mode}»: ${err ? `${err}. ` : ""}${AVISO_REINSTALAR}`)
    }
  })
}

/** Impone un perfil de energía o vuelve a automático. Solo lo llama `tlpPerfil.ts`, que
 *  espera a que el helper esté libre y se entera aquí de si ha fallado. */
export function aplicarPerfilTlp(perfil: PerfilTlp, alFallar: () => void): void {
  if (!tlpAvailable || tlpBusy.get()) return

  ejecutarHelper(perfil, (ok, err) => {
    _setTlpPerfil(ok ? perfil : leerPerfil())
    if (ok) return
    alFallar()
    notify("critical", `No se pudo cambiar el modo de energía de TLP (${perfil}): ${err ? `${err}. ` : ""}${AVISO_REINSTALAR}`)
  })
}
