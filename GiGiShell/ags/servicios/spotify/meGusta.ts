import { createState, onCleanup } from "ags"
import type { EstadoReproductor } from "../multimedia/mpris"
import { parseTrackId } from "./parse"
import { isLiked, setLiked } from "./SpotifyService"
import { spotifyVinculado } from "./vinculacion"

type PistaSeleccionada = Pick<EstadoReproductor, "esSpotify" | "esAnuncio" | "trackIdCrudo">

type Pista = {
  id: string
  guardando: boolean
  /** Lo último que se sabe de la biblioteca; null hasta que responde la consulta o un guardado. */
  servidor: boolean | null
  falloConsulta: boolean
}

export function usarMeGustaSpotify() {
  const [visible, setVisible] = createState(false)
  const [marcado, setMarcado] = createState(false)
  let pista: Pista | null = null
  let idSeleccionado: string | null = null
  let accesoDenegado = false

  function sincronizar() {
    const id = spotifyVinculado.get() && !accesoDenegado ? idSeleccionado : null
    if ((pista?.id ?? null) === id) return

    pista = id ? { id, guardando: false, servidor: null, falloConsulta: false } : null
    setMarcado(false)
    setVisible(pista !== null)
    if (!pista) return

    const consulta = pista
    void isLiked(consulta.id).then((estado) => {
      if (pista !== consulta) return
      if (estado === "denied") {
        accesoDenegado = true
        sincronizar()
      } else if (estado !== "unavailable") {
        // La consulta pudo leerse antes de un guardado ya confirmado: no lo pisa.
        consulta.servidor ??= estado === "liked"
        if (!consulta.guardando) setMarcado(consulta.servidor)
      } else {
        consulta.falloConsulta = true
        ocultarSiSeDesconoce(consulta)
      }
    })
  }

  /** Si la consulta falla y ningún guardado aclara el estado, un corazón vacío sería inventado: se oculta hasta la siguiente pista. */
  function ocultarSiSeDesconoce(p: Pista) {
    if (p.falloConsulta && !p.guardando && p.servidor === null) setVisible(false)
  }

  function actualizar(estado: PistaSeleccionada | null) {
    idSeleccionado = estado?.esSpotify && !estado.esAnuncio ? parseTrackId(estado.trackIdCrudo) : null
    sincronizar()
  }

  async function alternar() {
    const guardado = pista
    if (!guardado || guardado.guardando) return
    guardado.guardando = true
    const anterior = marcado.get()
    setMarcado(!anterior)
    const correcto = await setLiked(guardado.id, !anterior)
    guardado.guardando = false
    if (correcto) guardado.servidor = !anterior
    else if (pista === guardado) {
      setMarcado(guardado.servidor ?? anterior)
      ocultarSiSeDesconoce(guardado)
    }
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
