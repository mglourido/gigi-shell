// servicios/energia/brilloAhorro.ts
//
// El objetivo viene de `brilloAhorroCalculo.ts` y siempre parte del brillo apuntado.
// Un cambio externo cede el control al usuario; la restauración pendiente se guarda
// en disco porque DDC conserva el valor al morir AGS. Diseño y casos límite:
// docs/hyprland-modulos/energia/brillo.md.
import { brightness, brightnessSupported, applyBrightness } from "../pantalla/brightness"
import {
  powerSaveActive,
  reduceBrightnessInPowerSave,
  powerSaveBrightnessMode,
  powerSaveBrightnessPct,
  powerSaveBrightnessDropPct,
  leerBrilloAntesDelAhorro,
  guardarBrilloAntesDelAhorro,
} from "./powerState"
import { objetivoBrilloAhorro } from "./brilloAhorroCalculo"

/** Ver el bloque de arriba: cubre el redondeo del ida y vuelta hardware→udev→compuesto. */
const TOLERANCIA = 0.03

let arrancado = false
/** ¿Hay una reducción NUESTRA vigente ahora mismo? */
let reducido = false
/** Último valor que escribimos, para reconocer nuestro propio eco. */
let ultimoAplicado: number | null = null

// La suspensión falsa no aplica el ahorro de brillo: el diseño y sus motivos están
// en docs/suspension-falsa.md. Mantén separados ambos ciclos de vida.

/** El objetivo, calculado SIEMPRE desde `base` —el brillo de antes de que bajáramos nada—
 *  y no desde el valor vivo: en modo relativo, partir de lo ya bajado restaría otra vez en
 *  cada reconciliación y la pantalla se apagaría sola a base de eventos. `null` = no hay
 *  nada que bajar (ver `objetivoBrilloAhorro`). */
function objetivoActual(base: number): number | null {
  return objetivoBrilloAhorro(
    base,
    powerSaveBrightnessMode.get(),
    powerSaveBrightnessPct.get(),
    powerSaveBrightnessDropPct.get(),
  )
}

function aplicar(valor: number): void {
  // El orden importa: `applyBrightness` llama a `setBrightness` de forma SÍNCRONA, así que
  // el vigilante de abajo corre dentro de esta misma llamada. Si `ultimoAplicado` no
  // estuviera ya puesto, nuestro propio cambio se leería como un cambio del usuario y
  // tiraría el apunte en el acto.
  ultimoAplicado = valor
  applyBrightness(valor)
}

function reconciliar(): void {
  const quiere = powerSaveActive.get() && reduceBrightnessInPowerSave.get()

  // Sin backend no hay nada que bajar ni que restaurar, y forzarlo escribiría en el vacío
  // (o, en el camino `backlight` ausente, en el LED de scroll-lock: ver brightness.ts).
  // No es un caso raro al arrancar: el sondeo DDC tarda ~1 s y esto puede correr antes.
  if (!brightnessSupported.get()) return

  if (quiere) {
    if (!reducido) {
      reducido = true
      // Apunte SÍNCRONO en disco antes de tocar nada (ver la cabecera). Solo si no hay
      // uno ya: un apunte vivo al ENTRAR es el que dejó un AGS que murió reduciendo, y
      // el brillo de ahora es el que él bajó — pisarlo con eso perdería el valor real
      // para siempre, que es justo lo que el apunte existe para evitar.
      if (leerBrilloAntesDelAhorro() === null) guardarBrilloAntesDelAhorro(brightness.get())
    }
    // Con el apunte ya tirado (el usuario tomó el mando durante el ahorro) no se vuelve a
    // imponer nada: la reducción sigue "vigente" solo para no re-armarse sola.
    const base = leerBrilloAntesDelAhorro()
    if (base === null) return
    const objetivo = objetivoActual(base)
    // Sin margen para bajar (ya se está en el suelo, o el objetivo fijo subiría y la
    // reducción relativa tampoco llega): no se escribe nada. El apunte se queda puesto y
    // la salida del ahorro repone el mismo valor, que es inofensivo — siempre que se vigile
    // también el cambio manual: sin `ultimoAplicado`, el vigilante no veía que el usuario
    // había subido el brillo y la salida se lo volvía a bajar.
    if (objetivo === null) {
      ultimoAplicado ??= brightness.get()
      return
    }
    if (ultimoAplicado !== null && Math.abs(ultimoAplicado - objetivo) < 0.001) return
    aplicar(objetivo)
    return
  }

  // Salida del ahorro — o recuperación de un apunte huérfano que dejó un AGS muerto: son
  // el mismo camino a propósito, y por eso la condición mira el DISCO y no `reducido`.
  const previo = leerBrilloAntesDelAhorro()
  reducido = false
  ultimoAplicado = null
  if (previo === null) return
  guardarBrilloAntesDelAhorro(null)
  applyBrightness(previo)
}

/**
 * Arranca el vigilante. Va con el resto de `init*` de fondo del `setTimeout` de 4 s de
 * `app.ts`: siembra del ESTADO (`powerSaveActive` ya está resuelto y el apunte está en
 * disco), no de eventos ocurridos mientras espera.
 */
export function initBrilloAhorro(): void {
  if (arrancado) return
  arrancado = true

  // Cualquier escritura ajena durante nuestra reducción cede el mando definitivamente.
  brightness.subscribe(() => {
    if (!reducido || ultimoAplicado === null) return
    if (leerBrilloAntesDelAhorro() === null) return
    if (Math.abs(brightness.get() - ultimoAplicado) <= TOLERANCIA) return
    guardarBrilloAntesDelAhorro(null)
  })

  powerSaveActive.subscribe(reconciliar)
  reduceBrightnessInPowerSave.subscribe(reconciliar)
  powerSaveBrightnessMode.subscribe(reconciliar)
  powerSaveBrightnessPct.subscribe(reconciliar)
  powerSaveBrightnessDropPct.subscribe(reconciliar)
  // El backend puede confirmarse DESPUÉS de esto (DDC tarda ~1 s): sin esta suscripción,
  // arrancar ya dentro del ahorro no bajaría el brillo nunca, y un apunte huérfano de un
  // AGS muerto no se recuperaría hasta el siguiente cambio de estado.
  brightnessSupported.subscribe(reconciliar)

  reconciliar()
}
