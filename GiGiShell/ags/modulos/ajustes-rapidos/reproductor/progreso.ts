import { createState, onCleanup, type Accessor } from "ags"
import GLib from "gi://GLib"
import { fijarPosicion } from "../../../servicios/multimedia/controlReproductor"
import { clavePista, crearDuracionReproductor, type ReproductorProgreso } from "../../../servicios/multimedia/duracionReproductor"
import { formatMediaTime, safeMediaPosition } from "../../../servicios/multimedia/mediaProgress"

const SEEK_GRACIA_US = 1_500_000
const SEEK_TOLERANCIA_S = 1.5

export function usarProgreso(visible: Accessor<boolean>, reproduciendo: Accessor<boolean>) {
  const [disponible, setDisponible] = createState(false)
  const [buscable, setBuscable] = createState(false)
  const [fraccion, setFraccion] = createState(0)
  const [posicion, setPosicion] = createState("")
  const [duracion, setDuracion] = createState("")
  const [arrastre, setArrastre] = createState<number | null>(null)
  let reproductor: ReproductorProgreso | null = null
  let pista = ""
  let segundos: number | null = null
  let posicionBuscada: number | null = null
  let buscadaHastaUs = 0
  let reloj: number | null = null

  const duracionMpris = crearDuracionReproductor((p, clave) => {
    if (p === reproductor && clave === pista) actualizarDuracion()
  })

  function publicarPosicion(valor: number, total: number) {
    setFraccion(valor / total)
    setPosicion(formatMediaTime(valor))
  }

  function actualizarPosicion() {
    if (!reproductor || segundos === null) {
      setDisponible(false)
      setBuscable(false)
      setArrastre(null)
      posicionBuscada = null
      setFraccion(0)
      setPosicion("")
      setDuracion("")
      return
    }

    // Algunos reproductores obedecen SetPosition aunque omitan can_seek.
    setBuscable(reproductor.can_seek !== false)
    if (arrastre.get() !== null) return

    const valor = safeMediaPosition(reproductor.position, segundos)
    if (posicionBuscada !== null) {
      const llego = Math.abs(valor - posicionBuscada) <= SEEK_TOLERANCIA_S
      if (!llego && GLib.get_monotonic_time() <= buscadaHastaUs) return
      posicionBuscada = null
    }
    publicarPosicion(valor, segundos)
    setDuracion(formatMediaTime(segundos))
    setDisponible(true)
  }

  function actualizarDuracion() {
    segundos = reproductor && duracionMpris.leer(reproductor, visible.get() && reproduciendo.get())
    actualizarPosicion()
  }

  function actualizar(p: ReproductorProgreso | null) {
    const clave = p ? clavePista(p) : ""
    if (reproductor !== p || pista !== clave) {
      setArrastre(null)
      posicionBuscada = null
      reproductor = p
      pista = clave
    }
    actualizarDuracion()
  }

  function previsualizar(valor: number) {
    if (!buscable.get() || segundos === null) return
    setArrastre(valor)
    setPosicion(formatMediaTime(valor * segundos))
  }

  function buscar(valor: number) {
    if (arrastre.get() === null) return
    setArrastre(null)
    if (!reproductor || segundos === null || !buscable.get()) {
      actualizarPosicion()
      return
    }

    const destino = Math.max(0, Math.min(segundos, valor * segundos))
    if (!fijarPosicion(reproductor, destino)) {
      actualizarPosicion()
      return
    }
    // MPRIS tarda en confirmar el salto. Durante esa espera se muestra el destino.
    posicionBuscada = destino
    buscadaHastaUs = GLib.get_monotonic_time() + SEEK_GRACIA_US
    publicarPosicion(destino, segundos)
  }

  function detenerReloj() {
    if (reloj === null) return
    GLib.source_remove(reloj)
    reloj = null
  }

  function sincronizarReloj() {
    if (!visible.get()) {
      detenerReloj()
      return
    }
    actualizarDuracion()
    reloj ??= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
      actualizarPosicion()
      return GLib.SOURCE_CONTINUE
    })
  }

  const soltar = visible.subscribe(sincronizarReloj)
  sincronizarReloj()
  onCleanup(() => {
    soltar()
    detenerReloj()
    duracionMpris.cerrar()
  })
  return { disponible, buscable, fraccion, posicion, duracion, arrastre, actualizar, previsualizar, buscar }
}
