// servicios/energia/tlpAuto.ts
//
// Conmuta la CONFIGURACIÓN de TLP («Normal»/«Ahorro») al entrar y salir del modo ahorro,
// con su propio interruptor en Ajustes > Energía. El perfil SAV es otro interruptor y lo
// aplica `tlpPerfil.ts`.
//
// Merece la pena porque TLP es, después del brillo, el mayor knob de consumo del sistema:
// un solo `tlp start` toca a la vez `energy_perf_policy`, ASPM del PCIe, APM de los discos,
// el power-save del wifi y el autosuspend de USB. Nada de eso lo puede hacer el shell por
// su cuenta.
//
// Vive aparte de `tlp.ts` a propósito: aquel es el servicio (estado + helper root) y no
// sabe nada del ahorro; meterle aquí la dependencia lo ataría a `powerState` para siempre.
//
// ─────────────────────────────────────────────────────────────────────────────────────
// RESPETAR EL CAMBIO MANUAL, SIN NECESIDAD DE UNA BANDERA
// -------------------------------------------------------
// Al entrar se apunta el modo que había y se pide "ahorro". Al salir solo se restaura **si
// el modo activo sigue siendo el que pusimos**: si el usuario le dio a "Normal" a mano
// durante el ahorro, `tlpMode` ya no es "ahorro" y aquí no se toca nada. Sale gratis
// porque `tlp.ts` solo publica el modo cuando el helper root ha salido con éxito, así que
// `tlpMode` es el estado REAL del sistema, no una intención. La decisión es
// `pasoConfigAhorro` (`tlpPerfilCalculo.ts`, probada con Node).
//
// Con el helper ocupado no se decide nada: `tlpMode` aún no dice lo que va a haber. Salir
// del ahorro en ese hueco (activar el modo gaming justo tras entrar) leía el modo viejo y
// dejaba la configuración de ahorro puesta. Se repite el paso cuando el helper queda libre.
import { tlpAvailable, tlpMode, tlpBusy, setTlpMode } from "./tlp"
import { pasoConfigAhorro, type TlpMode } from "./tlpPerfilCalculo"
import { powerSaveActive, tlpAutoInPowerSave } from "./powerState"

let arrancado = false
/** Modo que había antes de que el ahorro lo cambiara, o `null` si no hay cambio vigente. */
let modoPrevio: TlpMode | null = null

function reconciliar(): void {
  if (!tlpAvailable || tlpBusy.get()) return
  const paso = pasoConfigAhorro(
    powerSaveActive.get() && tlpAutoInPowerSave.get(), modoPrevio, tlpMode.get())
  modoPrevio = paso.previo
  if (paso.aplicar !== null) setTlpMode(paso.aplicar)
}

/**
 * Arranca el vigilante. Va con el resto de `init*` de fondo del `setTimeout` de 4 s de
 * `app.ts`: siembra del estado (`tlpMode` se lee de `/etc/gigishell/tlp/active` al cargar el
 * módulo), no de eventos ocurridos mientras espera. Va ANTES de `initTlpPerfil()`: el cambio
 * de configuración lanza `tlp start`, que deshace el perfil, así que debe ir primero.
 *
 * NO hay recuperación de estado huérfano, y a diferencia del brillo aquí no hace falta: si
 * AGS muere con la configuración de ahorro puesta, el sistema se queda con MENOS consumo y
 * el selector de Ajustes lo enseña tal cual, leído de `/etc`. Es visible y reversible con un
 * clic — al revés que un brillo bajo, que además contamina `display.json`.
 */
export function initTlpAuto(): void {
  if (arrancado || !tlpAvailable) return
  arrancado = true

  powerSaveActive.subscribe(reconciliar)
  tlpAutoInPowerSave.subscribe(reconciliar)
  tlpBusy.subscribe(reconciliar)

  reconciliar()
}
