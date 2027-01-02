import { For } from "ags"
import { Gtk } from "ags/gtk4"
import { createState } from "ags"
import { suscribirPotenciaBateria } from "../../../../servicios/energia/potenciaBateria"
import { leerDatosBateria, observarBateria } from "../../../../servicios/energia/fuenteBateria"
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
  const porcentaje = () => leerDatosBateria()?.porcentaje ?? 0
  const estaCompleta = () => leerDatosBateria()?.completa ?? false

  let potenciaInstantanea: number | null = null

  const crearTooltip = () => {
    const bateria = leerDatosBateria()
    if (!bateria) return ""
    let texto = `  ${bateria.porcentaje}%`
    if (bateria.completa || (bateria.cargando && bateria.fraccion >= 1)) {
      texto += "\n✓"
    } else if (bateria.cargando) {
      if (bateria.tiempoHastaCarga > 0) texto += `\n↑ ${formatearTiempoBateria(bateria.tiempoHastaCarga)}`
    } else {
      if (bateria.tiempoHastaDescarga > 0) texto += `\n↓ ${formatearTiempoBateria(bateria.tiempoHastaDescarga)}`
    }
    const vatios = potenciaInstantanea && potenciaInstantanea > 0
      ? potenciaInstantanea
      : Math.abs(bateria.tasaEnergia)
    if (vatios > 0) {
      texto += `\n${bateria.cargando ? "↑" : "↓"} ${vatios.toFixed(1).replace(".", ",")} W`
    }
    return texto
  }

  const [presente, establecerPresente] = createState(!!leerDatosBateria()?.presente)
  // `equals` por contenido: ver `mismasClases` en datosBateria.ts.
  const [clasesCuerpo, establecerClasesCuerpo] = createState([
    "battery-body",
    claseEstadoBateria(porcentaje(), !!leerDatosBateria()?.cargando),
  ], { equals: mismasClases })
  const [clasesSegmentos, establecerClasesSegmentos] = createState(
    clasesSegmentosBateria(porcentaje(), !!leerDatosBateria()?.cargando, estaCompleta()),
    { equals: mismosSegmentos },
  )
  const [tooltip, establecerTooltip] = createState(crearTooltip())

  // El texto del tooltip solo se recalcula mientras el puntero esta encima: fuera
  // de ese momento nadie lo lee y su unico dato caro (la potencia instantanea) ni
  // siquiera se esta sondeando.
  let punteroDentro = false

  const sincronizar = () => {
    const bateria = leerDatosBateria()
    establecerPresente(!!bateria?.presente)
    establecerClasesCuerpo(["battery-body", claseEstadoBateria(porcentaje(), !!bateria?.cargando)])
    establecerClasesSegmentos(clasesSegmentosBateria(porcentaje(), !!bateria?.cargando, estaCompleta()))
    if (punteroDentro) establecerTooltip(crearTooltip())
  }

  let cancelarPotencia: (() => void) | null = null
  const dejarDeConsumirPotencia = () => {
    cancelarPotencia?.()
    cancelarPotencia = null
  }
  const empezarAConsumirPotencia = () => {
    if (cancelarPotencia || !punteroDentro || !leerDatosBateria()?.presente || !visibilidad.refrescar.get()) return
    cancelarPotencia = suscribirPotenciaBateria((vatios) => {
      potenciaInstantanea = vatios
      establecerTooltip(crearTooltip())
    })
  }
  cicloVida.registrar(dejarDeConsumirPotencia)

  // Lo que se VE: nivel, carga y presencia. Con la barra sin refrescar no se pinta nada,
  // y la suscripción a `refrescar` de abajo sincroniza al volver.
  cicloVida.registrar(observarBateria([
    "notify::percentage", "notify::charging", "notify::state", "notify::is-present",
  ], () => {
    if (!visibilidad.refrescar.get()) return
    sincronizar()
    if (leerDatosBateria()?.presente) empezarAConsumirPotencia()
    else dejarDeConsumirPotencia()
  }))
  // Solo alimentan el tooltip, y UPower los cambia en casi cada refresco descargando:
  // sin el puntero encima no hay nada que recalcular.
  cicloVida.registrar(observarBateria([
    "notify::time-to-empty", "notify::time-to-full", "notify::energy-rate",
  ], () => {
    if (punteroDentro) establecerTooltip(crearTooltip())
  }))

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
