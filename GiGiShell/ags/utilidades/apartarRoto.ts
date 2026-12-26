// Los JSON de ~/.config/gigishell se pueden editar a mano, así que ninguno se pisa a ciegas:
// - ilegible (corrupto o no es un objeto): se mueve a `copias-de-seguridad/`, se avisa y queda `{}`;
// - legible pero con algo que guardar tiraría: quien guarda no escribe y llama a `avisarSinGuardar`.
import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import textos from "../textos/ficheros.json" with { type: "json" }
import { formatearTexto } from "../textos/formatear.ts"

/** El demonio de notificaciones es el propio AGS: al arrancar aún no está y el aviso se perdería. */
const ESPERA_AVISO_MS = 3000
const ILEGIBLE = "string:x-gigishell-event:configuracion.ilegible"
const SIN_GUARDAR = "string:x-gigishell-event:configuracion.sin-guardar"

const nombreDe = (ruta: string) => ruta.slice(ruta.lastIndexOf("/") + 1)

function avisar(
  pista: string, aviso: { titulo: string; cuerpo: string }, datos: Record<string, string>,
): void {
  const fallo = (e: unknown) => console.error("[ficheros] no se pudo avisar:", e)
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, ESPERA_AVISO_MS, () => {
    // `execAsync` lanza síncrono si falta el binario.
    try {
      void execAsync(["notify-send", "-a", "GiGiShell",
        "-h", "string:x-gigishell-source:system",
        "-h", pista,
        aviso.titulo, formatearTexto(aviso.cuerpo, datos)]).catch(fallo)
    } catch (e) { fallo(e) }
    return false
  })
}

/** Avisa de que `ruta` se ha dejado como estaba. `claves`, las culpables si se conocen. */
export function avisarSinGuardar(ruta: string, claves: string[] = []): void {
  console.warn(`[ficheros] ${ruta}: no se guarda ${claves.join(", ")}`)
  avisar(SIN_GUARDAR, claves.length ? textos.sinGuardarClaves : textos.sinGuardar,
    { fichero: nombreDe(ruta), claves: claves.join(", ") })
}

/**
 * El objeto que hay en `ruta` (`{}` si no está o está vacío). Lo ilegible se aparta y se devuelve
 * `{}`; `null` si ni siquiera se pudo apartar: entonces no se escribe encima.
 */
export function leerObjetoOApartar(ruta: string): Record<string, unknown> | null {
  let contenido: Uint8Array
  try {
    const [ok, leido] = GLib.file_get_contents(ruta)
    if (!ok) return {}
    contenido = leido
  } catch (_) {
    return GLib.file_test(ruta, GLib.FileTest.EXISTS) ? null : {}
  }
  const texto = new TextDecoder().decode(contenido)
  try {
    const objeto = JSON.parse(texto)
    if (objeto && typeof objeto === "object" && !Array.isArray(objeto)) return objeto
  } catch (_) { /* JSON inválido */ }
  if (!texto.trim()) return {}

  const fichero = nombreDe(ruta)
  const carpeta = `${GLib.get_user_config_dir()}/gigishell/copias-de-seguridad`
  const copia = `${carpeta}/${fichero}.${new Date().toISOString().replaceAll(":", "-")}`
  try {
    GLib.mkdir_with_parents(carpeta, 0o700)
    GLib.file_set_contents(copia, contenido)
    GLib.file_set_contents(ruta, "{}\n")
  } catch (e) {
    console.error(`[ficheros] no se pudo apartar ${ruta}:`, e)
    avisar(SIN_GUARDAR, textos.sinCopia, { fichero })
    return null
  }
  avisar(ILEGIBLE, textos.ilegible, { fichero, copia })
  return {}
}
