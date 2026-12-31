import { createState, onCleanup } from "ags"
import type { EstadoReproductor } from "../multimedia/mpris"
import { parseTrackId } from "./parse"
import { isLiked, setLiked } from "./SpotifyService"
import { spotifyVinculado } from "./vinculacion"

type PistaSeleccionada = Pick<EstadoReproductor, "esSpotify" | "esAnuncio" | "trackIdCrudo">

export function usarMeGustaSpotify() {
  const [visible, setVisible] = createState(false)
  const [marcado, setMarcado] = createState(false)
  let pista: { id: string, guardando: boolean, cambio: boolean } | null = null
  let idSeleccionado: string | null = null
  let accesoDenegado = false

  function sincronizar() {
    const id = spotifyVinculado.get() && !accesoDenegado ? idSeleccionado : null
    if ((pista?.id ?? null) === id) return

    pista = id ? { id, guardando: false, cambio: false } : null
    setMarcado(false)
    setVisible(pista !== null)
    if (!pista) return

    const consulta = pista
    void isLiked(consulta.id).then((estado) => {
      if (pista !== consulta) return
      if (estado === "denied") {
        accesoDenegado = true
        sincronizar()
      } else if (!consulta.cambio && estado !== "unavailable") {
        setMarcado(estado === "liked")
      }
    })
  }

  function actualizar(estado: PistaSeleccionada | null) {
    idSeleccionado = estado?.esSpotify && !estado.esAnuncio ? parseTrackId(estado.trackIdCrudo) : null
    sincronizar()
  }

  async function alternar() {
    const guardado = pista
    if (!guardado || guardado.guardando) return
    guardado.guardando = true
    guardado.cambio = true
    const anterior = marcado.get()
    setMarcado(!anterior)
    const correcto = await setLiked(guardado.id, !anterior)
    guardado.guardando = false
    if (pista === guardado && !correcto) setMarcado(anterior)
  }

  const soltar = spotifyVinculado.subscribe(() => {
    accesoDenegado = false
    sincronizar()
  })
  onCleanup(() => {
    soltar()
    pista = null
  })

  return { visible, marcado, actualizar, alternar }
}
