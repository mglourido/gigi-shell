import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import { estadoSpotify } from "../multimedia/mpris"
import { suenaStreamLocal } from "../multimedia/streamLocal"
import { enfocarVentanaReproductor } from "../multimedia/ventanaReproductor"
import { parseTrackId } from "./parse"
import { transferToThisDevice } from "./SpotifyService"

export function crearAccionesReproduccionSpotify() {
  const reproductorActual = () => estadoSpotify.get()?.reproductor ?? null
  const esperas = new Map<number, () => void>()
  let cerrado = false
  let enCurso = false
  let reanudado = false

  const esperar = (ms: number) => new Promise<void>((resolver) => {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      esperas.delete(id)
      resolver()
      return GLib.SOURCE_REMOVE
    })
    esperas.set(id, resolver)
  })

  async function alternar(): Promise<void> {
    const reproductor = reproductorActual()
    if (!reproductor || cerrado) return
    if (estadoSpotify.get()?.reproduciendo !== true) {
      // Reanudar no espera a una transferencia en vuelo, y la releva: su plan B reabriría la pista.
      reanudado = true
      reproductor.play_pause()
      return
    }

    if (enCurso) return
    enCurso = true
    reanudado = false
    try {
      const identidad = {
        entry: reproductor.entry,
        busName: reproductor.bus_name,
        identity: reproductor.identity || "Spotify",
      }
      let local = await suenaStreamLocal(identidad)
      // PipeWire puede tardar un instante en marcar el nodo como activo.
      if (!local && !cerrado) {
        await esperar(350)
        if (!cerrado) local = await suenaStreamLocal(identidad)
      }
      if (cerrado || reanudado || reproductorActual() !== reproductor) return
      if (local) {
        reproductor.play_pause()
        return
      }

      const resultado = await transferToThisDevice()
      if (cerrado || reanudado || reproductorActual() !== reproductor || resultado === "ok") return
      if (resultado === "denied" || resultado === "unavailable") {
        const id = parseTrackId(reproductor.trackid || "")
        if (id && reproductor.can_control) {
          try {
            reproductor.open_uri(`spotify:track:${id}`)
            return
          } catch { /* se informa abajo */ }
        }
      }

      const mensaje = resultado === "no-device"
        ? "No se pudo traer el audio: este equipo no aparece como dispositivo de Spotify Connect."
        : "No se pudo traer el audio a este equipo."
      void execAsync(["notify-send", "-a", "Spotify", "-i", "spotify", "Spotify", mensaje]).catch(() => {})
    } finally {
      enCurso = false
    }
  }

  return {
    alternar,
    enfocar: () => enfocarVentanaReproductor(reproductorActual()),
    cerrar: () => {
      cerrado = true
      for (const [id, resolver] of esperas) {
        GLib.source_remove(id)
        resolver()
      }
      esperas.clear()
    },
  }
}
