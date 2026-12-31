import GLib from "gi://GLib"
import { alternarReproduccion } from "../multimedia/controlReproductor"
import { estadoSpotify } from "../multimedia/mpris"
import { suenaStreamLocal } from "../multimedia/streamLocal"
import { enfocarVentanaReproductor } from "../multimedia/ventanaReproductor"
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
      // Reanudar no espera a una transferencia en vuelo, y la releva: si fallara después, pausaría
      // lo reanudado.
      reanudado = true
      alternarReproduccion(reproductor)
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
      const relevado = () => cerrado || reanudado || reproductorActual() !== reproductor
      if (relevado()) return
      if (!local && (await transferToThisDevice()) === "ok") return
      // Suena aquí, o fuera y no se puede traer (sin cuenta, Premium o red): se pausa donde suene.
      // No usar `open_uri` de respaldo: no detiene lo que suena en el móvil.
      if (!relevado() && estadoSpotify.get()?.reproduciendo === true) alternarReproduccion(reproductor)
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
