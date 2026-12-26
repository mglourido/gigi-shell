// El reloj de la barra: clic izquierdo abre el calendario, clic derecho maneja el cronómetro, y solo
// hay temporizador de refresco mientras algo se mueve y la barra se ve.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { relojes, vencer } from "../../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../../_dobles.ts"

const [formato, ponerFormato] = createState("24h")
const [segundos, ponerSegundos] = createState(false)
const [tic] = createState(0)
const [cronometro, ponerCronometro] = createState({ estado: "parado", inicioMs: 0, acumuladoMs: 0 } as any)
const [temporizador, ponerTemporizador] = createState({ estado: "parado" } as any)
const [visible, ponerVisible] = createState(true)
const [congelada] = createState(false)

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/tiempo/Reloj.tsx", {
  dobles: {
    "ags/estado/shell": { toggleCalendar: espia("calendario") },
    "ags/modulos/ajustes/preferences": {
      timeFormat: formato, relojBarraSegundos: segundos,
      formatClock: (_a: unknown, _b: unknown, con: boolean) => `${formato()}${con ? ":ss" : ""}`,
    },
    "ags/servicios/sistema/reloj": { ticReloj: tic },
    "ags/modulos/calendario/reloj/estadoReloj": {
      cronometro, temporizador, iniciarCronometro: espia("iniciar"), pausarCronometro: espia("pausar"),
    },
    "ags/modulos/calendario/reloj/tiempos": {
      formatearCronometroCorto: () => "CRONO", formatearRestante: () => "TEMPO",
      msHastaSiguienteTick: () => 500, msHastaSiguienteTickAscendente: () => 700,
      restanteTemporizador: () => 1000, transcurrido: () => 1000,
    },
  },
})

const montar = () => {
  relojes.clear()
  return m.default({ visibilidad: { visible, refrescar: visible, congelada } })
}

test("clic izquierdo abre el calendario; el derecho arranca y para el cronómetro", { skip: sinAgs }, () => {
  const w = montar()
  const [izquierdo, derecho] = deTipo(w, "Gtk.GestureClick")
  anotado()
  izquierdo.props.onPressed()
  derecho.props.onPressed()
  ponerCronometro({ estado: "corriendo" })
  derecho.props.onPressed()
  ponerCronometro({ estado: "pausado" })
  derecho.props.onPressed()
  assert.deepEqual(anotado().map((a) => a[0]), ["calendario", "iniciar", "pausar", "iniciar"])
  ponerCronometro({ estado: "parado" })
  desmontar()
})

test("enseña hora, temporizador y cronómetro, y solo entonces pide refrescos", { skip: sinAgs }, () => {
  const w = montar()
  const leer = () => textos(w).filter((t) => t !== "│" && t !== "󰀠")
  assert.deepEqual(leer(), ["24h"])
  assert.equal(relojes.size, 0, "con nada moviéndose no hay temporizador")
  ponerFormato("12h")
  assert.deepEqual(leer(), ["12h"])
  ponerTemporizador({ estado: "pausado" })
  assert.deepEqual(leer(), ["12h", "TEMPO"], "un temporizador en pausa sigue a la vista")
  assert.equal(relojes.size, 0)
  ponerTemporizador({ estado: "corriendo" })
  ponerCronometro({ estado: "corriendo" })
  assert.deepEqual(leer(), ["12h", "TEMPO", "CRONO"])
  assert.equal(relojes.size, 1)
  vencer()
  assert.equal(relojes.size, 1, "se reprograma mientras corre")
  ponerCronometro({ estado: "pausado" })
  assert.deepEqual(leer(), ["12h", "TEMPO"], "el cronómetro pausado desaparece")
  ponerVisible(false)
  assert.equal(relojes.size, 0, "barra oculta: sin despertares")
  ponerVisible(true)
  assert.equal(relojes.size, 1)
  ponerTemporizador({ estado: "parado" })
  ponerSegundos(true)
  assert.deepEqual(leer(), ["12h:ss"])
  assert.equal(relojes.size, 1)
  desmontar()
  assert.equal(relojes.size, 0)
  ponerSegundos(false)
})
