// El reloj de la barra: clic izquierdo abre el calendario, clic derecho maneja el cronómetro, y solo
// hay temporizador de refresco mientras algo se mueve y la barra se ve.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { GLib, relojes, vencer } from "../../../../servicios/energia/_falsos.ts"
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
    "gi://GLib": { default: { ...GLib, DateTime: { new_now_local: () => ({ get_hour: () => 13, get_minute: () => 5, get_second: () => 9 }) } } },
    "ags/estado/shell": { toggleCalendar: espia("calendario") },
    "ags/modulos/ajustes/preferences": {
      timeFormat: formato, relojBarraSegundos: segundos,
      formatClock: (_a: unknown, _b: unknown, con: boolean) => formato() === "12h" ? `01:05${con ? ":09" : ""} PM` : `13:05${con ? ":09" : ""}`,
    },
    "ags/servicios/sistema/reloj": { ticReloj: tic },
    "ags/modulos/calendario/reloj/estadoReloj": {
      cronometro, temporizador, iniciarCronometro: espia("iniciar"), pausarCronometro: espia("pausar"),
    },
    "ags/utilidades/intervalos": {
      msHastaSiguienteTick: () => 500, msHastaSiguienteTickAscendente: () => 700,
    },
    "ags/modulos/calendario/reloj/tiempos": {
      formatearCronometroCorto: () => "CRONO", formatearRestante: () => "TEMPO",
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
  assert.deepEqual(leer(), ["13:05"])
  assert.equal(relojes.size, 0, "con nada moviéndose no hay temporizador")
  ponerFormato("12h")
  assert.deepEqual(leer(), ["01:05 PM"])
  ponerTemporizador({ estado: "pausado" })
  assert.deepEqual(leer(), ["01:05 PM", "TEMPO"], "un temporizador en pausa sigue a la vista")
  assert.equal(relojes.size, 0)
  ponerTemporizador({ estado: "corriendo" })
  ponerCronometro({ estado: "corriendo" })
  assert.deepEqual(leer(), ["01:05 PM", "TEMPO", "CRONO"])
  assert.equal(relojes.size, 1)
  vencer()
  assert.equal(relojes.size, 1, "se reprograma mientras corre")
  ponerCronometro({ estado: "pausado" })
  assert.deepEqual(leer(), ["01:05 PM", "TEMPO"], "el cronómetro pausado desaparece")
  ponerVisible(false)
  assert.equal(relojes.size, 0, "barra oculta: sin despertares")
  ponerVisible(true)
  assert.equal(relojes.size, 1)
  ponerTemporizador({ estado: "parado" })
  ponerSegundos(true)
  assert.deepEqual(leer(), ["01:05:09 PM"])
  assert.equal(relojes.size, 1)
  desmontar()
  assert.equal(relojes.size, 0)
  ponerSegundos(false)
})

// Como en `Barra.tsx`: al revelarse enciende `refrescar` 200 ms ANTES de `visible`, y al
// esconderse apaga `visible` y, detrás, `refrescar`.
const montarEnBarra = () => {
  const [seVe, fijarSeVe] = createState(true)
  const [refresca, fijarRefresca] = createState(true)
  relojes.clear()
  const w = m.default({ visibilidad: { visible: seVe, refrescar: refresca, congelada } })
  return {
    w,
    ocultar: () => { fijarSeVe(false); fijarRefresca(false) },
    revelar: () => { fijarRefresca(true); fijarSeVe(true) },
    dejarDeRefrescar: () => fijarRefresca(false),
  }
}

test("al revelarse la barra los contadores en marcha vuelven a moverse", { skip: sinAgs }, () => {
  ponerCronometro({ estado: "corriendo", inicioMs: 0, acumuladoMs: 0 })
  const barra = montarEnBarra()
  barra.ocultar()
  assert.equal(relojes.size, 0, "oculta no despierta")
  barra.revelar()
  assert.equal(relojes.size, 1, "a la vista y sin tick: la cifra se queda parada hasta el minuto")
  desmontar()
  assert.equal(relojes.size, 0)
  ponerCronometro({ estado: "parado", inicioMs: 0, acumuladoMs: 0 })
})

test("al esconderse la barra la hora no retrocede a una lectura anterior", { skip: sinAgs }, () => {
  ponerFormato("24h")
  const barra = montarEnBarra()
  // Lo que hace el binding de GTK: leer la etiqueta CADA VEZ que se le avisa, no cuando la mira el test.
  const etiqueta = arbol(barra.w).map((n: any) => n?.props?.label)
    .find((l: any) => typeof l === "function" && l() === "13:05")
  let pintado = etiqueta()
  const baja = etiqueta.subscribe(() => { pintado = etiqueta() })
  ponerFormato("12h")
  barra.ocultar()
  assert.equal(pintado, "01:05 PM", "mientras se desliza hacia arriba enseña la hora de antes")
  ponerFormato("24h")
  assert.equal(pintado, "01:05 PM", "oculta no repinta")
  barra.revelar()
  assert.equal(pintado, "13:05")
  baja()
  desmontar()
})

test("sin refresco (suspensión falsa: ventana desmapeada) no queda ningún tick", { skip: sinAgs }, () => {
  ponerCronometro({ estado: "corriendo", inicioMs: 0, acumuladoMs: 0 })
  const barra = montarEnBarra()
  barra.revelar()
  barra.dejarDeRefrescar()
  assert.equal(relojes.size, 0)
  desmontar()
  ponerCronometro({ estado: "parado", inicioMs: 0, acumuladoMs: 0 })
})
