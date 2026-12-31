// Coordina la configuración Normal/Ahorro. SAV y AC se deciden aparte en tlpPerfil.ts.
import { aplicarConfiguracionTlp, tlpAvailable, tlpBusy, tlpMode, type TlpMode } from "./tlp"
import { powerSaveActive, tlpAutoInPowerSave } from "./powerState"

let arrancado = false
let modoSuspension: TlpMode | null = null
let motivo: TlpMode | null = null
let modoPrevio: TlpMode | null = null
/** Una selección en Ajustes anula el ahorro de batería en curso, no el siguiente. */
let seleccionManual = false
let fallo: TlpMode | null = null
let revision = 0

function reconciliar(): void {
  if (!tlpAvailable || tlpBusy.get()) return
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

function ahorroSolicitado(): boolean {
  return powerSaveActive.get() && tlpAutoInPowerSave.get()
}

function modoSolicitado(): TlpMode | null {
  return modoSuspension ?? (ahorroSolicitado() && !seleccionManual ? "ahorro" : null)
}

function alCambiarMotivo(): void {
  if (!ahorroSolicitado()) seleccionManual = false
  const deseado = modoSolicitado()
  if (deseado !== motivo) {
    motivo = deseado
    revision++
    fallo = null
  }
  reconciliar()
}

/** Selección explícita en Ajustes. Su éxito sustituye la configuración de referencia. */
export function seleccionarModoTlp(modo: TlpMode): void {
  // El selector también avisa al pulsar la opción marcada. Tomarlo como una elección
  // olvidaría el modo previo y dejaría puesto el que impuso el ahorro.
  if (modo === tlpMode.get()) return
  aplicarConfiguracionTlp(modo, (ok) => {
    if (!ok) return
    modoPrevio = null
    fallo = null
    modoSuspension = null
    seleccionManual = ahorroSolicitado()
    motivo = modoSolicitado()
  })
}

/** La suspensión falsa tiene prioridad, también sobre una selección manual anterior. */
export function fijarModoTlpSuspensionFalsa(modo: TlpMode | null): void {
  // Al arrancar el shell se restauran todos los efectores: eso no debe adelantar el
  // automatismo, que `app.ts` aparta para no competir con la construcción de las ventanas.
  if (modo === null && !arrancado) return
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
