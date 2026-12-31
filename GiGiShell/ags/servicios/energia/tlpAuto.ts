// Coordina la configuración Normal/Ahorro. SAV y AC se deciden aparte en tlpPerfil.ts.
import { aplicarConfiguracionTlp, tlpAvailable, tlpBusy, tlpMode, type TlpMode } from "./tlp"
import { powerSaveActive, tlpAutoInPowerSave } from "./powerState"

let arrancado = false
let modoSuspension: TlpMode | null = null
let motivo: TlpMode | null = null
let modoPrevio: TlpMode | null = null
let seleccionManual = false
let fallo: TlpMode | null = null
let revision = 0

function reconciliar(): void {
  if (!tlpAvailable || tlpBusy.get() || seleccionManual) return
  const actual = tlpMode.get()
  // Sin un modo registrado no podemos restaurar un tlp.conf personalizado.
  if (actual === null) return

  if (motivo !== null && modoPrevio === null) modoPrevio = actual
  const deseado = motivo ?? modoPrevio
  if (deseado === null || deseado === actual) {
    if (motivo === null) modoPrevio = null
    return
  }
  if (deseado === fallo) return

  const intento = revision
  aplicarConfiguracionTlp(deseado, (ok) => {
    // Conservamos el modo previo hasta ver que la restauración se aplicó.
    // Un fallo no debe relanzar el ayudante al liberarse, pero otro motivo puede reintentarlo.
    if (!ok && intento === revision) fallo = deseado
  })
}

function modoSolicitado(): TlpMode | null {
  return modoSuspension ?? (powerSaveActive.get() && tlpAutoInPowerSave.get() ? "ahorro" : null)
}

function alCambiarMotivo(): void {
  const deseado = modoSolicitado()
  if (deseado !== motivo) {
    motivo = deseado
    revision++
    fallo = null
    if (motivo === null) seleccionManual = false
  }
  reconciliar()
}

/** Selección explícita en Ajustes. Su éxito sustituye la configuración de referencia. */
export function seleccionarModoTlp(modo: TlpMode): void {
  aplicarConfiguracionTlp(modo, (ok) => {
    if (!ok) return
    modoPrevio = null
    fallo = null
    seleccionManual = modoSolicitado() !== null
  })
}

/** La suspensión falsa tiene prioridad mientras solicite una configuración concreta. */
export function fijarModoTlpSuspensionFalsa(modo: TlpMode | null): void {
  modoSuspension = modo
  initTlpAuto()
  alCambiarMotivo()
}

export function initTlpAuto(): void {
  if (arrancado || !tlpAvailable) return
  arrancado = true

  powerSaveActive.subscribe(alCambiarMotivo)
  tlpAutoInPowerSave.subscribe(alCambiarMotivo)
  tlpBusy.subscribe(reconciliar)
  alCambiarMotivo()
}
