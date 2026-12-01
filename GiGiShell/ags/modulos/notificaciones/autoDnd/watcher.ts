// notifications/autoDnd/watcher.ts
//
// Silencio automático. Publica qué condiciones hay activas (juego, app marcada, pantalla
// completa) y deja a `notificacionPermitida` decidir con la política de cada una.
//
// NO toca `notifd.dontDisturb`. Un interruptor global no puede expresar «solo sistema» ni «estas
// apps», y compartirlo con el botón de la barra obligaba a adivinar quién lo había encendido.
// El No molestar manual sigue siendo independiente y tapa todo.
//
// Solo afecta a popups y sonido: `ingest()` guarda la notificación igual, así que panel,
// historial y reglas no cambian.
//
// Un único watcher para todo el shell (no por monitor). Se arranca una vez desde
// app.ts vía initAutoDnd(); llamarlo más de una vez es no-op.

import AstalHyprland from "gi://AstalHyprland"
import GLib from "gi://GLib"
import { condicionesActivas } from "./detect.ts"
import { idEscritorioEnfocado } from "../../../servicios/escritorios/escritorioEnfocado.ts"
import { permitidaEnCondiciones, type CondicionSilencio } from "./politica.ts"
import { expirarPopupsNoPermitidos } from "../popup/pila.ts"
import { autoDndFullscreenApps, silencioAuto } from "../../ajustes/preferences.ts"
import {
  esClienteRegistradoComoJuego,
  iniciarRegistroJuegos,
  revisionVentanas,
} from "../../../servicios/juegos/registro"

let started = false
let activas: Set<CondicionSilencio> = new Set()

export function notificacionPermitida(notificacion: { appName: string; source?: string }): boolean {
  return permitidaEnCondiciones(notificacion, activas, silencioAuto.get())
}

const mismasCondiciones = (a: ReadonlySet<CondicionSilencio>, b: ReadonlySet<CondicionSilencio>) =>
  a.size === b.size && [...a].every((condicion) => b.has(condicion))

/** `forzarExpiracion`: la POLÍTICA ha cambiado (`silencioAuto`), así que los popups vivos se
 *  revisan aunque las condiciones activas sigan siendo las mismas. */
function evaluate(forzarExpiracion: boolean): void {
  const hypr = AstalHyprland.get_default()
  iniciarRegistroJuegos()
  // Sólo cuenta lo que hay en el workspace que estás mirando: un juego en
  // fullscreen en otro workspace no debe silenciar hasta que te muevas a él.
  const anteriores = activas
  activas = condicionesActivas(
    hypr.get_clients?.() ?? [],
    autoDndFullscreenApps.get(),
    idEscritorioEnfocado(hypr),
    esClienteRegistradoComoJuego,
  )
  // El filtro solo frena los popups NUEVOS; los que ya estaban en pantalla
  // seguirían tapando el juego hasta agotar su tiempo. Con las mismas condiciones y la misma
  // política no hay nada nuevo que retirar: lo que había se decidió con ellas.
  if (forzarExpiracion || !mismasCondiciones(anteriores, activas)) {
    expirarPopupsNoPermitidos(notificacionPermitida)
  }
}

// `revisionVentanas` llega a ráfagas: un cambio de foco son DOS eventos de Hyprland
// (`activewindow` + `activewindowv2`, medido en el socket) y un cambio de escritorio unos cinco,
// y con `follow_mouse = 1` eso pasa cada vez que el puntero cruza de una ventana a otra. Cada
// evaluación recorre todos los clientes por GObject (~5,5 µs con 3 ventanas, medido en gjs, y
// crece con ellas), así que la ráfaga se agrupa en una sola, en un `idle`. Lo que llegue entre el
// evento y el `idle` se filtra con las condiciones de antes, igual que antes de su evento.
let evaluacionPendiente: number | null = null
let expiracionPendiente = false

function programarEvaluacion(forzarExpiracion = false): void {
  expiracionPendiente ||= forzarExpiracion
  if (evaluacionPendiente !== null) return
  evaluacionPendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    evaluacionPendiente = null
    const forzar = expiracionPendiente
    expiracionPendiente = false
    try { evaluate(forzar) } catch (e) { console.error("[notif autoDnd] evaluación falló:", e) }
    return GLib.SOURCE_REMOVE
  })
}

export function initAutoDnd(): void {
  if (started) return
  started = true

  // El registro singleton ya concentra los eventos Hyprland y los reintentos tardíos.
  revisionVentanas.subscribe(() => programarEvaluacion())
  autoDndFullscreenApps.subscribe(() => programarEvaluacion())
  silencioAuto.subscribe(() => programarEvaluacion(true))
  evaluate(true)
}
