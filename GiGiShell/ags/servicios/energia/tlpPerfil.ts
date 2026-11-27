// servicios/energia/tlpPerfil.ts
//
// Único dueño del perfil de energía de TLP: AC con el modo gaming, SAV con el modo ahorro
// (si su interruptor está encendido) y automático en el resto. La decisión es
// `perfilDeseado` (`tlpPerfilCalculo.ts`); aquí solo se compara con el perfil puesto.
//
// Comparar con lo PUESTO (`tlpPerfil`, la anotación del helper) cubre tres casos sin código
// propio: volver a imponer el perfil tras un cambio de configuración Normal/Ahorro (su
// `tlp start` lo deshace y borra la anotación), recuperar el modo manual huérfano de un
// AGS que murió jugando, y no tocar TLP si el shell nunca impuso nada.
import GLib from "gi://GLib"
import { tlpAvailable, tlpBusy, tlpPerfil, aplicarPerfilTlp } from "./tlp"
import { perfilDeseado, type PerfilTlp } from "./tlpPerfilCalculo"
import {
  powerSaveActive, tlpSavInPowerSave, modoGaming, hayModoGaming,
} from "./powerState"

/** Techo de la espera antes de registrar GameMode: una orden a TLP tarda ~1 s. */
const ESPERA_MAXIMA_MS = 8000

let arrancado = false
/** Perfil cuyo cambio falló. No se reintenta hasta que cambie algo: sin esto, soltar
 *  `tlpBusy` tras el fallo relanzaría el helper en bucle, con una notificación por vuelta. */
let fallido: PerfilTlp | null = null

function reconciliar(): void {
  if (!tlpAvailable || tlpBusy.get()) return
  const deseado = perfilDeseado({
    gaming: hayModoGaming(),
    ahorro: powerSaveActive.get(),
    savEnAhorro: tlpSavInPowerSave.get(),
  })
  if (deseado === tlpPerfil.get() || deseado === fallido) return
  aplicarPerfilTlp(deseado, () => { fallido = deseado })
}

function alCambiarMotivo(): void {
  fallido = null
  reconciliar()
}

/** Se resuelve cuando TLP ya tiene el perfil de AC (o ha fallado, o pasa el techo). El modo
 *  gaming espera aquí para registrar GameMode DESPUÉS de TLP, que si no pisaría sus ajustes. */
export function cuandoTlpEnAc(): Promise<void> {
  if (!tlpAvailable) return Promise.resolve()
  return new Promise((resolver) => {
    let cancelar: (() => void) | null = null
    let plazo = 0
    const listo = () => !tlpBusy.get() && (tlpPerfil.get() === "ac" || fallido === "ac")
    const terminar = () => {
      cancelar?.()
      cancelar = null
      if (plazo) GLib.source_remove(plazo)
      plazo = 0
      resolver()
    }
    if (listo()) return resolver()
    cancelar = tlpBusy.subscribe(() => { if (listo()) terminar() })
    plazo = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ESPERA_MAXIMA_MS, () => {
      plazo = 0
      terminar()
      return GLib.SOURCE_REMOVE
    })
  })
}

/**
 * Arranca el vigilante, en el `setTimeout` de 4 s de `app.ts` y DESPUÉS de `initTlpAuto()`:
 * el orden de las suscripciones es el orden en que actúan, y la configuración va primero.
 */
export function initTlpPerfil(): void {
  if (arrancado || !tlpAvailable) return
  arrancado = true

  powerSaveActive.subscribe(alCambiarMotivo)
  tlpSavInPowerSave.subscribe(alCambiarMotivo)
  modoGaming.subscribe(alCambiarMotivo)
  tlpBusy.subscribe(reconciliar)

  reconciliar()
}
