import GLib from "gi://GLib"
import { execAsync } from "ags/process"

/** Writer compartido por los deslizadores: AstalWp limita el setter a 1.5; por
 * encima se usa `wpctl` con una sola escritura en vuelo por endpoint. La ruta
 * rápida invalida escrituras amplificadas pendientes. Detalle: `docs/hyprland-modulos/audio/README.md`.
 */

/** Tope del setter de AstalWp. Por encima hay que ir por `wpctl`. */
export const LIMITE_ASTAL = 1.5

/** Los endpoints aún no están listos para escritura al emitir `*-added` ni en
 * su primera notificación. Todas las escrituras iniciales pasan por este helper,
 * que espera, verifica y reintenta: `docs/hyprland-modulos/audio/README.md`.
 */
const ESPERA_INICIALIZACION_MS = 500
/** Margen tras la notificación de inicialización, y entre comprobaciones. */
const REINTENTO_MS = 100
/** Tope de escrituras: cubre también el tramo amplificado, que va por `wpctl` y tarda. */
const MAX_INTENTOS = 5

const ESPERA_MS = 60

type Endpoint = { id: number; volume: number }

type Senalable = Endpoint & {
  connect(senal: string, cb: () => void): number
  disconnect(id: number): void
}

/**
 * Aplica a un endpoint RECIÉN APARECIDO el valor que devuelva `objetivo()` en cuanto
 * acepte escrituras, y comprueba que cuaja (ver el bloque de arriba). `objetivo` se
 * vuelve a leer en cada intento: si el preset cambia o desaparece entretanto, manda
 * el actual. `alEscribir` avisa de cada escritura (para abrir ventanas de eco) y
 * `alTerminar` de que el trámite ha acabado, haya cuajado o no. Devuelve la función
 * que lo cancela; llamarla en la baja del endpoint es obligatorio.
 */
export function aplicarAlInicializar(
  ep: Senalable,
  objetivo: () => number | undefined,
  avisos: { alEscribir?: () => void; alTerminar?: () => void } = {},
): () => void {
  let temporizador: number | null = null
  let intentos = 0
  let terminado = false

  const programar = (ms: number) => {
    if (temporizador !== null) GLib.source_remove(temporizador)
    temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      temporizador = null
      intentar()
      return GLib.SOURCE_REMOVE
    })
  }

  const terminar = () => {
    if (terminado) return
    terminado = true
    if (temporizador !== null) { GLib.source_remove(temporizador); temporizador = null }
    try { ep.disconnect(manejador) } catch { }
    avisos.alTerminar?.()
  }

  const intentar = () => {
    const valor = objetivo()
    // Tolerancia de 1 punto: la curva cúbica no devuelve el valor exacto escrito.
    if (valor === undefined || Math.abs(ep.volume - valor) <= 0.01 || intentos >= MAX_INTENTOS) {
      terminar()
      return
    }
    intentos++
    fijarVolumenEndpoint(ep, valor)
    avisos.alEscribir?.()
    programar(REINTENTO_MS)
  }

  // La primera notificación es la de inicialización: el valor ya está en su escala.
  // Adelanta la espera larga a `REINTENTO_MS`. Tras la primera escritura ya hay una
  // comprobación en marcha, y el eco de la escritura no debe aplazarla.
  const manejador = ep.connect("notify::volume", () => {
    if (intentos === 0) programar(REINTENTO_MS)
  })
  programar(ESPERA_INICIALIZACION_MS)
  return terminar
}

type Estado = { pendiente: number; enVuelo: boolean; temporizador: number | null }

const estados = new Map<number, Estado>()

function estadoDe(id: number): Estado {
  let e = estados.get(id)
  if (!e) {
    e = { pendiente: 0, enVuelo: false, temporizador: null }
    estados.set(id, e)
  }
  return e
}

function cancelarPendiente(estado: Estado) {
  if (estado.temporizador !== null) {
    GLib.source_remove(estado.temporizador)
    estado.temporizador = null
  }
}

function programarAmplificado(ep: Endpoint, estado: Estado) {
  if (estado.temporizador !== null || estado.enVuelo) return
  estado.temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ESPERA_MS, () => {
    estado.temporizador = null
    const valor = estado.pendiente
    if (valor <= LIMITE_ASTAL) {
      fijarVolumenEndpoint(ep, valor)
      return GLib.SOURCE_REMOVE
    }
    estado.enVuelo = true
    execAsync(["wpctl", "set-volume", `${ep.id}`, valor.toFixed(2)])
      .catch(() => { })
      .finally(() => {
        estado.enVuelo = false
        // Lo que haya llegado mientras tanto manda sobre lo que se acaba de escribir.
        if (estado.pendiente !== valor) fijarVolumenEndpoint(ep, estado.pendiente)
      })
    return GLib.SOURCE_REMOVE
  })
}

/**
 * Suelta el estado de un endpoint que ha desaparecido. Sin esto el mapa crecía con
 * una entrada por cada stream que sonara en la sesión (los ids de PipeWire no se
 * reutilizan pronto, así que nunca se pisaban). Lo llaman los vigilantes de presets
 * en `*-removed`. Un `wpctl` ya en vuelo no se ve afectado: guarda su propio estado.
 */
export function olvidarEndpoint(id: number): void {
  const estado = estados.get(id)
  if (!estado) return
  cancelarPendiente(estado)
  estados.delete(id)
}

/** Fija el volumen de un endpoint aceptando el tramo amplificado (>150 %). */
export function fijarVolumenEndpoint(ep: Endpoint, valor: number): void {
  const estado = estadoDe(ep.id)
  estado.pendiente = valor
  if (valor <= LIMITE_ASTAL) {
    cancelarPendiente(estado)
    try { ep.volume = valor } catch { }
    return
  }
  programarAmplificado(ep, estado)
}
