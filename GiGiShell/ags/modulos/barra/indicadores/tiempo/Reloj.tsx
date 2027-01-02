import { tiempoTranscurridoMs } from "../../../../servicios/sistema/tiempoTranscurrido.ts"
import { crearEspera } from "../../../../utilidades/espera.ts"
import { msHastaSiguienteTick, msHastaSiguienteTickAscendente } from "../../../../utilidades/intervalos.ts"
import { createState, createEffect } from "ags"
import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { toggleCalendar } from "../../../../estado/shell.tsx";
import { timeFormat, formatClock, relojBarraSegundos } from "../../../ajustes/preferences"
import { ticReloj } from "../../../../servicios/sistema/reloj"
import { crearCicloVida } from "../../../../utilidades/cicloVida"
import IndicadorAlarma from "./IndicadorAlarma"
import { crearHoraRespaldo } from "./horaRespaldo"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import {
  cronometro,
  iniciarCronometro,
  pausarCronometro,
  temporizador,
} from "../../../calendario/reloj/estadoReloj.ts"
import {
  formatearCronometroCorto,
  formatearRestante,
  restanteTemporizador,
  transcurrido,
} from "../../../calendario/reloj/tiempos.ts"

/**
 * La hora siempre es visible y los contadores se añaden a su derecha en orden fijo. El clic derecho
 * inicia o pausa el cronómetro del panel, pero no lo reinicia: borrar la medida solo se hace allí.
 * Sin tooltip a propósito: repetiría lo que ya se lee.
 */
export default function Reloj({ visibilidad }: { visibilidad: EstadoVisibilidadBarra }) {
  const cicloVida = crearCicloVida()
  const horaRespaldo = crearHoraRespaldo()
  let horaEnRespaldo = false
  let segundosHora: number | null = null
  let ultimoTiempo = 0
  const tiempoDisponible = () => {
    try {
      const actual = tiempoTranscurridoMs()
      if (Number.isFinite(actual)) ultimoTiempo = actual
    } catch { /* los contadores conservan el último valor disponible */ }
    return ultimoTiempo
  }

  /**
   * Lo que hay que pintar. La hora está SIEMPRE; `null` en un contador significa «no ocupa sitio».
   *
   * **Los dos contadores no tratan igual la pausa, y es a propósito.** El cronómetro pausado
   * desaparece de la barra (lo que se pide con el clic derecho es pararlo y quitarlo de en medio,
   * sin perder la medida, que sigue viva en el panel). El temporizador pausado se queda: tiene un
   * vencimiento pendiente que se va a reanudar, y esconderlo sería esconder que hay un aviso a
   * medias — se pausa desde el panel, además, así que nadie va a estar buscándolo en la barra.
   */
  interface Vista {
    temporizador: string | null
    cronometro: string | null
    hora: string
  }

  const vistaActual = (): Vista => {
    const t = temporizador.get()
    const c = cronometro.get()
    const ahora = tiempoDisponible()
    const segundos = relojBarraSegundos.get()
    const hora = horaRespaldo.leer(() => {
      const fecha = GLib.DateTime.new_now_local()
      return {
        hora: fecha.get_hour(), minuto: fecha.get_minute(), segundo: fecha.get_second(),
        texto: formatClock(fecha, undefined, segundos),
      }
    }, tiempoTranscurridoMs, timeFormat.get(), segundos)
    horaEnRespaldo = hora.respaldo
    segundosHora = hora.segundosDia
    return {
      temporizador: t.estado === "parado" ? null : formatearRestante(restanteTemporizador(t, ahora)),
      cronometro: c.estado === "corriendo" ? formatearCronometroCorto(transcurrido(c, ahora)) : null,
      hora: hora.texto,
    }
  }

  // Se congela la vista ENTERA, no una cadena: con dos contadores en pantalla, guardar solo el texto
  // del que mandara dejaría al otro con el valor de hace un rato al volver a mostrarse la barra.
  let ultimaVistaRenderizada = vistaActual()
  const [vista, establecerVista] = createState(ultimaVistaRenderizada)

  /** Lo que toca pintar: lo vivo con la barra a la vista, lo congelado mientras está oculta. */
  const vistaVisible = vista((v) => (visibilidad.visible() ? v : ultimaVistaRenderizada))

  const tick = crearEspera()
  cicloVida.registrar(tick.cancelar)

  // Cada cifra se realinea con su próximo cambio visible.
  function esperaTick(): number | null {
    const ahora = tiempoDisponible()
    const t = temporizador.get()
    const c = cronometro.get()
    const esperas: number[] = []
    if (t.estado === "corriendo") esperas.push(msHastaSiguienteTick(restanteTemporizador(t, ahora)))
    if (c.estado === "corriendo") esperas.push(msHastaSiguienteTickAscendente(transcurrido(c, ahora), 1000))
    // Con segundos en la hora, al próximo segundo de pared. Sin ellos la hora no añade tick: la
    // mueve el del minuto (`ticReloj`).
    if (horaEnRespaldo) {
      // Reintenta incluso si el tic global se detuvo. El contador propio solo vive
      // mientras se ve la barra, igual que los demás contadores.
      const resolucion = relojBarraSegundos.get() ? 1000 : 60_000
      const fase = segundosHora === null ? 0 : segundosHora * 1000
      esperas.push(msHastaSiguienteTickAscendente(fase, resolucion))
    } else if (relojBarraSegundos.get()) {
      let pared = 0
      try { pared = Date.now() } catch { /* se reintenta en un segundo */ }
      esperas.push(Number.isFinite(pared) ? msHastaSiguienteTickAscendente(pared, 1000) : 1000)
    }
    return esperas.length === 0 ? null : Math.min(...esperas)
  }

  function sincronizar() {
    establecerVista(vistaActual())
    // `refrescar` se activa durante la animación de entrada, antes que `visible`.
    const espera = visibilidad.refrescar.get() ? esperaTick() : null
    if (espera === null) tick.cancelar()
    else tick.programar(espera, () => {
      if (horaEnRespaldo) horaRespaldo.avanzar(espera)
      sincronizar()
    })
  }

  // Repinta al instante cuando el usuario cambia el formato en Ajustes > Región, fecha y hora.
  cicloVida.suscribir(timeFormat, sincronizar)
  // Al activar o quitar los segundos cambia el texto y, con él, si hace falta tick por segundo.
  cicloVida.suscribir(relojBarraSegundos, sincronizar)
  // Congelada no atiende ni el tic del minuto: al soltarse, el efecto de `refrescar` de abajo
  // vuelve a sincronizar (la barra reaparece por `showNow()`, que lo enciende).
  cicloVida.suscribir(ticReloj, () => { if (!visibilidad.congelada.get()) sincronizar() })
  cicloVida.suscribir(cronometro, sincronizar)
  cicloVida.suscribir(temporizador, sincronizar)

  let wasVisible = visibilidad.refrescar()

  // Única dependencia del efecto: el refresco local de esta barra. El resto
  // se lee con .get() para no re-ejecutar el efecto en cada tick.
  createEffect(() => {
    const visible = visibilidad.refrescar()
    if (!visible && wasVisible) {
      // Al ocultarse: congelar la etiqueta en lo que se muestra AHORA (antes se
      // cacheaba al mostrarse, quedando hasta 1 min desfasado durante el ocultado).
      ultimaVistaRenderizada = vista.get()
    }
    if (visible !== wasVisible) {
      wasVisible = visible
      // El tick cuelga de la visibilidad: al esconderse se suelta y al volver se
      // rearma ya alineado con el valor real, sin haber perdido medida por el camino.
      sincronizar()
      return
    }
    wasVisible = visible
  })
  sincronizar()

  /**
   * Clic derecho: en marcha lo para, parado o en pausa lo (re)arranca.
   *
   * `iniciarCronometro` sobre uno pausado **continúa** desde donde iba (conserva `acumuladoMs`, ver
   * `tiempos.ts`), no empieza de cero: por eso pararlo no pierde nada y volver a pulsar retoma la
   * misma medida. Reiniciar de verdad es cosa del botón del panel.
   */
  const alternarCronometro = () => {
    if (cronometro.get().estado === "corriendo") pausarCronometro()
    else iniciarCronometro()
  }

  return (
    <button
      valign={Gtk.Align.CENTER}
      cssClasses={["bar-pill-btn"]}
    >
      <box
        cssClasses={["bar-pill", "clock", "clock-pill"]}
        valign={Gtk.Align.CENTER}
        halign={Gtk.Align.CENTER}
        hexpand
        spacing={5}
      >
        {/* Una etiqueta por cifra y no una cadena montada a mano: el color va POR CIFRA, y un único
            `Gtk.Label` no puede llevar dos colores sin meter marcado Pango, que además obligaría a
            escapar el texto. Cada separador es su propia etiqueta por lo mismo — no es de ninguno de
            los dos, y en la cadena única habría heredado el color de quien fuera.

            Las cinco van SIEMPRE montadas y solo cambia su `visible`. Con posiciones fijas, el orden
            no depende de en qué orden se enciendan los contadores; construir y destruir etiquetas
            según hiciera falta sí lo haría.

            El aviso de alarma abre la pastilla y NO lleva separador detrás: aquí el `│` divide
            cifras que si no se leerían como una sola, y un icono no se confunde con un número. */}
        <IndicadorAlarma visibilidad={visibilidad} />
        <label
          valign={Gtk.Align.CENTER}
          label={vistaVisible((v) => v.hora)}
        />
        <label
          cssClasses={["clock-sep"]}
          valign={Gtk.Align.CENTER}
          visible={vistaVisible((v) => v.temporizador !== null)}
          label="│"
        />
        <label
          cssClasses={["clock-temporizador"]}
          valign={Gtk.Align.CENTER}
          visible={vistaVisible((v) => v.temporizador !== null)}
          label={vistaVisible((v) => v.temporizador ?? "")}
        />
        <label
          cssClasses={["clock-sep"]}
          valign={Gtk.Align.CENTER}
          visible={vistaVisible((v) => v.cronometro !== null)}
          label="│"
        />
        <label
          cssClasses={["clock-crono"]}
          valign={Gtk.Align.CENTER}
          visible={vistaVisible((v) => v.cronometro !== null)}
          label={vistaVisible((v) => v.cronometro ?? "")}
        />
      </box>
      <Gtk.GestureClick
        button={1}
        onPressed={() => toggleCalendar()}
      />
      <Gtk.GestureClick
        button={3}
        onPressed={alternarCronometro}
      />
    </button>
  )
}
