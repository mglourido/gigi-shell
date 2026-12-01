import AstalBattery from "gi://AstalBattery"
import { For } from "ags"
import { Gtk } from "ags/gtk4"
import { createState } from "ags"
import { suscribirPotenciaBateria } from "../../../../servicios/energia/potenciaBateria"
import { crearCicloVida } from "../../../../utilidades/cicloVida"
import {
  claseEstadoBateria,
  clasesSegmentosBateria,
  formatearTiempoBateria,
  mismasClases,
  mismosSegmentos,
} from "./datosBateria"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import { tituloBarra } from "../../componentes/tituloBarra"
import { pulsar } from "../../componentes/pulso"

export default function Bateria({ visibilidad }: { visibilidad: EstadoVisibilidadBarra }) {
  const cicloVida = crearCicloVida()
  const bateria = AstalBattery.get_default()
  const porcentaje = () => Math.round((bateria?.percentage ?? 0) * 100)
  const estaCompleta = () => bateria?.state === AstalBattery.State.FULLY_CHARGED

  let potenciaInstantanea: number | null = null

  const crearTooltip = () => {
    if (!bateria) return ""
    let texto = `  ${porcentaje()}%`
    if (estaCompleta() || (bateria.charging && bateria.percentage >= 1)) {
      texto += "\n✓"
    } else if (bateria.charging) {
      if (bateria.timeToFull > 0) texto += `\n↑ ${formatearTiempoBateria(bateria.timeToFull)}`
    } else {
      if (bateria.timeToEmpty > 0) texto += `\n↓ ${formatearTiempoBateria(bateria.timeToEmpty)}`
    }
    const vatios = potenciaInstantanea && potenciaInstantanea > 0
      ? potenciaInstantanea
      : Math.abs(bateria.energyRate)
    if (vatios > 0) {
      texto += `\n${bateria.charging ? "↑" : "↓"} ${vatios.toFixed(1).replace(".", ",")} W`
    }
    return texto
  }

  const [presente, establecerPresente] = createState(!!bateria?.isPresent)
  // `equals` por contenido: ver `mismasClases` en datosBateria.ts.
  const [clasesCuerpo, establecerClasesCuerpo] = createState([
    "battery-body",
    claseEstadoBateria(porcentaje(), !!bateria?.charging),
  ], { equals: mismasClases })
  const [clasesSegmentos, establecerClasesSegmentos] = createState(
    clasesSegmentosBateria(porcentaje(), !!bateria?.charging, estaCompleta()),
    { equals: mismosSegmentos },
  )
  const [tooltip, establecerTooltip] = createState(crearTooltip())

  // El texto del tooltip solo se recalcula mientras el puntero esta encima: fuera
  // de ese momento nadie lo lee y su unico dato caro (la potencia instantanea) ni
  // siquiera se esta sondeando.
  let punteroDentro = false

  const sincronizar = () => {
    establecerPresente(!!bateria?.isPresent)
    establecerClasesCuerpo(["battery-body", claseEstadoBateria(porcentaje(), !!bateria?.charging)])
    establecerClasesSegmentos(clasesSegmentosBateria(porcentaje(), !!bateria?.charging, estaCompleta()))
    if (punteroDentro) establecerTooltip(crearTooltip())
  }

  let cancelarPotencia: (() => void) | null = null
  const dejarDeConsumirPotencia = () => {
    cancelarPotencia?.()
    cancelarPotencia = null
  }
  const empezarAConsumirPotencia = () => {
    if (cancelarPotencia || !punteroDentro || !bateria?.isPresent || !visibilidad.refrescar.get()) return
    cancelarPotencia = suscribirPotenciaBateria((vatios) => {
      potenciaInstantanea = vatios
      establecerTooltip(crearTooltip())
    })
  }
  cicloVida.registrar(dejarDeConsumirPotencia)

  if (bateria) {
    // Lo que se VE: nivel, carga y presencia. Con la barra sin refrescar no se pinta nada,
    // y la suscripción a `refrescar` de abajo sincroniza al volver.
    cicloVida.conectarSenales(bateria, [
      "notify::percentage",
      "notify::charging",
      "notify::state",
      "notify::is-present",
    ], () => {
      if (!visibilidad.refrescar.get()) return
      sincronizar()
      if (bateria.isPresent) empezarAConsumirPotencia()
      else dejarDeConsumirPotencia()
    })
    // Solo alimentan el tooltip, y UPower los cambia en casi cada refresco descargando:
    // sin el puntero encima no hay nada que recalcular.
    cicloVida.conectarSenales(bateria, [
      "notify::time-to-empty",
      "notify::time-to-full",
      "notify::energy-rate",
    ], () => {
      if (punteroDentro) establecerTooltip(crearTooltip())
    })
  }

  cicloVida.suscribir(visibilidad.refrescar, () => {
    if (visibilidad.refrescar.get()) {
      sincronizar()
      empezarAConsumirPotencia()
    } else {
      dejarDeConsumirPotencia()
    }
  })

  const alEntrar = () => {
    punteroDentro = true
    establecerTooltip(crearTooltip())
    empezarAConsumirPotencia()
  }
  const alSalir = () => {
    punteroDentro = false
    dejarDeConsumirPotencia()
  }

  return (
    <box
      visible={presente}
      cssClasses={["battery"]}
      orientation={Gtk.Orientation.HORIZONTAL}
      spacing={3}
      halign={Gtk.Align.CENTER}
      valign={Gtk.Align.CENTER}
      $={(self: Gtk.Widget) => tituloBarra(self, tooltip)}
    >
      <Gtk.EventControllerMotion onEnter={alEntrar} onLeave={alSalir} />
      <box
        cssClasses={clasesCuerpo}
        orientation={Gtk.Orientation.HORIZONTAL}
        spacing={1}
        halign={Gtk.Align.CENTER}
        valign={Gtk.Align.CENTER}
      >
        <For each={clasesSegmentos}>
          {(clases) => (
            <box
              cssClasses={clases}
              $={(self: Gtk.Widget) => {
                if (clases.includes("charging-blink")) pulsar(self, "carga")
                else if (clases.includes("low-blink")) pulsar(self, "bateriaBaja")
              }}
            />
          )}
        </For>
      </box>
      <box cssClasses={["battery-cap"]} valign={Gtk.Align.CENTER} />
    </box>
  )
}
