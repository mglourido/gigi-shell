// Estado del indicador de micrófono de la barra: visible mientras haya un micro conectado y alguna
// app lo esté usando. La vista (`modulos/barra/indicadores/audio/Microfono.tsx`) solo lo pinta.

import AstalWp from "gi://AstalWp"
import { createState } from "ags"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { hayUsoDeMicrofono } from "./capturasMicrofono"
import { clasificacionPendiente, origenCapturas, sincronizarOrigenes } from "./origenCapturas"
import { obtenerAudioWirePlumber } from "./wireplumber"

type AppsIgnoradas = { get(): string[]; subscribe(callback: () => void): () => void }

export function crearEstadoIndicadorMicrofono(appsIgnoradas: AppsIgnoradas) {
  const cicloVida = crearCicloVida()
  // Un ÚNICO estado para la visibilidad, recalculado a mano en cada evento.
  //
  // Antes esto era `createComputed(() => hasMic() && isRecording())` sobre dos
  // estados, y el `&&` cortocircuitaba: gnim suscribe un computed a las
  // dependencias que ha LEÍDO en su primera evaluación (y, montado dentro de un
  // <With>, lo hace dentro de un effect scope, donde esa primera lista de
  // dependencias es la definitiva hasta que alguna de ellas cambie). WirePlumber
  // enumera de forma asíncrona —al construirse el bar `audio.microphones` y
  // `audio.recorders` están AMBOS vacíos, los nodos llegan unos ms después—, así
  // que `hasMic()` valía false, `isRecording()` no se llegaba a leer y el computed
  // se suscribía SOLO a hasMic: los `recorder-added` posteriores no invalidaban
  // nada y el icono se quedaba clavado en su false cacheado. Con un solo estado no
  // hay dependencias que rastrear que puedan salir mal.
  const [visible, setVisible] = createState(false)
  const [silenciado, setSilenciado] = createState(false)

  const audio = obtenerAudioWirePlumber()
  let micro = audio?.defaultMicrophone ?? null

  const syncMute = () => setSilenciado(!!micro?.mute)
  const alternarSilencio = () => {
    if (!micro) return
    const siguiente = !micro.mute
    micro.mute = siguiente
    setSilenciado(siguiente)
  }

  if (audio) {
    // PipeWire puede mantener fuentes virtuales incluso en equipos sin una
    // entrada física. Solo cuentan endpoints asociados a un Device real y
    // cuya ruta no esté marcada explícitamente como no disponible.
    const hayMicrofonoReal = () =>
      (audio.microphones ?? []).some((endpoint) => {
        if (!endpoint.device) return false
        const route = endpoint.route
        return !route || route.available !== AstalWp.Available.NO
      })

    // El micro se considera "activo" si alguna app tiene una captura abierta.
    // AstalWp ya expone esas capturas como `audio.recorders` y emite
    // `recorder-added`/`recorder-removed` al instante, así que en vez de sondear
    // `pactl` cada 2 s (un subproceso por monitor) reaccionamos a las señales:
    // cero subprocesos, cero timers y sin coste cuando no hay nada capturando.
    //
    // NO vale con contar `recorders`: ahí entra todo lo que capture una
    // ENTRADA de audio, incluido el monitor de un altavoz o la salida de otra
    // app. Nuestro propio `cava` (la onda de Spotify) encendía el icono al dar
    // a play. Quién es quién lo decide `capturasMicrofono.ts` con lo que
    // `origenCapturas.ts` averigua por `pactl`; ahí están las medidas.
    const hayCaptura = () => hayUsoDeMicrofono(
      audio.recorders,
      appsIgnoradas.get(),
      origenCapturas.get(),
      // Con una consulta en vuelo, lo aún sin clasificar espera: contarlo
      // haría parpadear el icono al arrancar una captura de sistema.
      clasificacionPendiente.get() ? "espera" : "cuenta",
    )

    // El mute NO oculta el icono: solo cambia su apariencia, para que se vea que una
    // app tiene el micro abierto aunque esté silenciado.
    //
    // `sincronizarOrigenes` no lanza nada si ya conoce todas las capturas
    // vivas, así que puede ir en el camino común sin miedo a un bucle:
    // recibir un veredicto vuelve a llamar aquí, y esa segunda vez ya no
    // pregunta nada. Esa vuelta es además lo que cierra la carrera de una
    // captura que aparezca con la consulta anterior en vuelo.
    const sync = () => {
      sincronizarOrigenes(audio.recorders)
      setVisible(hayMicrofonoReal() && hayCaptura())
    }
    sync()

    // TODAS las señales recalculan las DOS condiciones, no "cada una la suya".
    // El veredicto de hardware no puede quedarse cacheado: `microphone-added` es
    // un evento único, y si en ese instante el endpoint aún no tiene `device`
    // (WirePlumber registra el Device y el Endpoint por separado; al iniciar
    // sesión puede llegar el segundo antes que el primero), el micro salía como
    // inexistente y nada volvía a evaluarlo en toda la sesión: el icono ya no
    // aparecía por más que Discord abriera el micro. Recalculando ambas en cada
    // evento, cualquier señal posterior —incluida la del propio recorder— corrige
    // el veredicto.
    cicloVida.conectarSenales(audio, [
      "recorder-added",
      "recorder-removed",
      "microphone-added",
      "microphone-removed",
      "device-added",
      "device-removed",
    ], sync)
    // Cubre el caso de que ya hubiera una captura al arrancar/recargar AGS
    // (el recorder-added pudo emitirse antes de conectar los handlers).
    cicloVida.conectarSenales(audio, ["notify::recorders", "notify::microphones"], sync)
    // Apartar (o recuperar) una captura desde Ajustes tiene que verse al momento:
    // la lista cambia sin que WirePlumber emita nada. Igual el veredicto de
    // `pactl`, que llega unos ms después del evento que lo pidió.
    cicloVida.suscribir(appsIgnoradas, sync)
    cicloVida.suscribir(origenCapturas, sync)
    cicloVida.suscribir(clasificacionPendiente, sync)

    let desconectarMicro: (() => void) | null = null
    const enlazarMicro = (siguiente: AstalWp.Endpoint | null) => {
      desconectarMicro?.()
      micro = siguiente
      desconectarMicro = micro ? cicloVida.conectarSenales(micro, ["notify::mute"], syncMute) : null
      syncMute()
    }
    enlazarMicro(micro)
    cicloVida.conectarSenales(audio, ["notify::default-microphone"], () => enlazarMicro(audio.defaultMicrophone))
  }

  return { visible, silenciado, alternarSilencio }
}
