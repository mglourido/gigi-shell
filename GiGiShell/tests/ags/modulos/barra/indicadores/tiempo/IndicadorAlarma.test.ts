// El aviso de alarma próxima junto a la hora: cuándo aparece, cuándo se pone naranja y qué dice.
import assert from "node:assert/strict"
import test from "node:test"
import { createState } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar } from "../../../_dobles.ts"

const [tic, ponerTic] = createState(0)
const [alarmas, ponerAlarmas] = createState([] as string[])
const [congelada, ponerCongelada] = createState(false)
let aviso = { proximas: [] as string[], inminente: false }

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/tiempo/IndicadorAlarma.tsx", {
  dobles: {
    "ags/servicios/sistema/reloj": { ticReloj: tic },
    "ags/modulos/calendario/reloj/estadoReloj": { alarmas },
    "ags/modulos/calendario/reloj/planificadorAlarmas": {
      VENTANA_ALARMA_INMINENTE_MS: 15 * 60_000, avisoAlarmas: () => aviso, lineaAvisoAlarma: (p: string) => `· ${p}`,
    },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  },
})

test("aparece con alarmas en la próxima hora y cambia de color en los últimos minutos", { skip: sinAgs }, () => {
  const w = m.default({ visibilidad: { congelada } })
  assert.equal(w.props.visible(), false)
  aviso = { proximas: ["A"], inminente: false }
  ponerAlarmas(["A"])
  assert.equal(w.props.visible(), true)
  assert.equal(w.titulo(), "Alarma en la próxima hora\n· A")
  aviso = { proximas: ["A", "B"], inminente: false }
  ponerTic(1)
  assert.equal(w.titulo(), "2 alarmas en la próxima hora\n· A\n· B")
  ponerCongelada(true)
  aviso = { proximas: ["A"], inminente: true }
  ponerTic(2)
  assert.deepEqual(w.props.cssClasses(), ["clock-alarma"], "con la barra congelada no repinta")
  ponerCongelada(false)
  assert.deepEqual(w.props.cssClasses(), ["clock-alarma", "alarma-inminente"])
  assert.equal(w.titulo(), "Alarma en menos de 15 min\n· A")
  desmontar()
})
