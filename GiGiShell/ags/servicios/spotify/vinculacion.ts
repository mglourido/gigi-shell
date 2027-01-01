import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { createState } from "ags"
import { CREDS_FILE, hayCredenciales, releerCredenciales } from "./autenticacion"
import { prioridadNormal } from "../../utilidades/prioridadNormal"
import textos from "../../textos/ajustes/personalizacion.json" with { type: "json" }

const SCRIPT = `${GLib.get_user_config_dir()}/ags/scripts/spotify-auth.sh`
const SIGTERM = 15
/** Los ids de Spotify son alfanuméricos; cualquier otra cosa acabaría rota dentro de la URL de autorización. */
const FORMATO_CLAVE = /^[A-Za-z0-9]+$/

/** ¿Hay una cuenta vinculada? Lo leen la tarjeta de Ajustes y el corazón de Quick Settings. */
const [spotifyVinculado, setSpotifyVinculado] = createState(hayCredenciales())
/** El script está esperando la autorización en el navegador. */
const [vinculacionEnCurso, setVinculacionEnCurso] = createState(false)
/** Último fallo, ya redactado; vacío si no lo hay. */
const [errorVinculacion, setErrorVinculacion] = createState("")

export { spotifyVinculado, vinculacionEnCurso, errorVinculacion }

let proceso: Gio.Subprocess | null = null
let cancelada = false

/** Releer el disco: el usuario pudo vincular o borrar el fichero desde un terminal. */
export function sincronizarVinculacion() {
  setSpotifyVinculado(releerCredenciales())
}

/** Última línea no vacía de lo que el script escribió por stderr: es el motivo del fallo. */
function motivoDelFallo(stderr: string | null): string {
  const lineas = (stderr ?? "").split("\n").map((l) => l.trim()).filter(Boolean)
  return lineas[lineas.length - 1] ?? textos.spotify.errores.generico
}

export function vincularSpotify(clientId: string, clientSecret: string) {
  if (proceso) return
  const id = clientId.trim()
  const secreto = clientSecret.trim()
  if (!FORMATO_CLAVE.test(id) || !FORMATO_CLAVE.test(secreto)) {
    setErrorVinculacion(textos.spotify.errores.datos)
    return
  }

  const lanzador = new Gio.SubprocessLauncher({
    flags: Gio.SubprocessFlags.STDERR_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE,
  })
  lanzador.setenv("SPOTIFY_CLIENT_ID", id, true)
  lanzador.setenv("SPOTIFY_CLIENT_SECRET", secreto, true)

  let lanzado: Gio.Subprocess
  try {
    lanzado = lanzador.spawnv(prioridadNormal(["bash", SCRIPT]))
  } catch (e) {
    setErrorVinculacion(textos.spotify.errores.generico)
    return
  }
  proceso = lanzado
  cancelada = false
  setErrorVinculacion("")
  setVinculacionEnCurso(true)

  lanzado.communicate_utf8_async(null, null, (_origen, resultado) => {
    let stderr: string | null = null
    try { [, , stderr] = lanzado.communicate_utf8_finish(resultado) } catch (e) { /* sin salida */ }
    const correcto = lanzado.get_if_exited() && lanzado.get_exit_status() === 0
    proceso = null
    sincronizarVinculacion()
    // Cancelar el usuario no es un fallo: no se le enseña un error por algo que pidió.
    setErrorVinculacion(correcto || cancelada ? "" : motivoDelFallo(stderr))
    // El último: quien lo observa (la tarjeta) decide con el resto de estados ya puestos.
    setVinculacionEnCurso(false)
  })
}

export function cancelarVinculacion() {
  if (!proceso) return
  cancelada = true
  // El trap del script usa SIGTERM para liberar el puerto del callback.
  proceso.send_signal(SIGTERM)
}

export function desvincularSpotify() {
  if (proceso) return
  try {
    GLib.unlink(CREDS_FILE)
  } catch (e) { /* ya no estaba */ }
  setErrorVinculacion("")
  sincronizarVinculacion()
}
