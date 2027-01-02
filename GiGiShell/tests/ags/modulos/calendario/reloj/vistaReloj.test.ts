// Reloj: cronómetro, temporizador y alarmas. Cada botón llama a su operación, los tics solo corren
// con la vista a la vista y no queda ningún temporizador al desmontar.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, porClase, textos, tiene, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const crono = estado({ estado: "parado" })
const tempo = estado({ estado: "parado", duracionMs: 0 })
const alarmas = estado([] as any[])
const visible = estado(true)
let duracion = 0
let alDuracion: (ms: number) => void
let formulario: any = null

let m: any
if (!sinAgs) {
  const dobles: Record<string, any> = {
    "ags/modulos/calendario/reloj/estadoReloj": {
      cronometro: crono, temporizador: tempo, alarmas, restanteTemporizadorAhora: () => 5,
      iniciarCronometro: espia("iniciarCrono"), pausarCronometro: espia("pausarCrono"), reiniciarCronometro: espia("reiniciarCrono"),
      iniciarTemporizador: espia("iniciar"), pausarTemporizador: espia("pausar"), continuarTemporizador: espia("continuar"),
      cancelarTemporizador: espia("cancelar"), fijarDuracionTemporizador: espia("duracion"),
      alternarAlarma: espia("alternar"), eliminarAlarma: espia("eliminar"),
    },
    "ags/modulos/calendario/reloj/planificadorAlarmas": {
      textoProximaActivacion: (a: any) => a.activa ? "mañana" : null, textoRepeticion: () => "Una vez",
    },
    "ags/modulos/calendario/reloj/tiempos": {
      formatearCronometro: (ms: number) => `crono ${ms}`, transcurrido: () => 0,
      formatearRestante: (ms: number) => `resta ${ms}`,
    },
    "ags/modulos/calendario/calendario/campos": {
      crearCampoDuracion: (ms: number, cambiar: (ms: number) => void) => {
        duracion = ms
        alDuracion = cambiar
        return { widget: widget("campoDuracion"), obtener: () => duracion, establecer: (x: number) => { duracion = x } }
      },
    },
    "ags/modulos/calendario/reloj/FormularioAlarma": { FormularioAlarma: (p: any) => widget("formulario", p) },
    "ags/modulos/calendario/formularioEnOverlay": {
      crearFormularioEnOverlay: () => ({ montar: (f: () => any) => { formulario = f() }, desmontar: () => { formulario = null }, montado: () => formulario !== null }),
    },
    "ags/modulos/calendario/estado": { hoyReactivo: estado("2030-01-01") },
    "ags/servicios/sistema/reloj": { ticReloj: estado(0) },
    "ags/modulos/calendario/dominio/fechas": { formatearFechaLarga: (f: string) => f },
    "gi://GLib": { default: (globalThis as any).GLib },
  }
  const { GLib } = await import("../../../_tsx.ts")
  dobles["gi://GLib"] = { default: GLib }
  GLib.DateTime = { new_now_local: () => ({ format: () => "12:00:00" }) }
  const RUTA = "ags/modulos/calendario"
  const cargar = async (n: string) => (dobles[`${RUTA}/${n}`] = await cargarTsx(`${RUTA}/${n}.tsx`, { dobles }))
  dobles["ags/componentes/Interruptor"] = await cargarTsx("ags/componentes/Interruptor.tsx", { dobles })
  for (const n of ["reloj/Cronometro", "reloj/Temporizador", "reloj/ListaAlarmas", "reloj/VistaReloj"]) {
    m = await cargar(n)
  }
}

/** Botón creado a mano (`new Gtk.Button`) cuya etiqueta hija dice ahora `texto`. */
const boton = (v: any, texto: string) => {
  const rotulo = (b: any) => b.hijos[0]?.llamadas.filter(([n]: [string]) => n === "set_label").at(-1)?.[1][0] ?? b.hijos[0]?.props.label
  const [hallado] = deTipo(v, "Gtk.Button").filter((b) => rotulo(b) === texto)
  assert.ok(hallado, texto)
  return hallado
}

test("cronómetro y temporizador: cada botón según el estado, y tics solo a la vista", { skip: sinAgs }, () => {
  relojes.clear()
  const v = m.VistaReloj({ visible })
  anotado()
  pulsar(boton(v, "Iniciar"))
  assert.equal(anotado()[0][0], "iniciar")
  const principales = () => deTipo(v, "Gtk.Button").filter((b) => tiene(b, "primario"))
  const [temporizador, cronometro] = principales()
  pulsar(cronometro)
  assert.deepEqual(anotado(), [["iniciarCrono"]])
  const basicos = relojes.size
  crono.poner({ estado: "corriendo" })
  tempo.poner({ estado: "corriendo", duracionMs: 1000 })
  assert.equal(relojes.size, basicos + 2)
  pulsar(temporizador)
  pulsar(cronometro)
  pulsar(boton(v, "Cancelar"))
  pulsar(boton(v, "Reiniciar"))
  assert.deepEqual(anotado().map((a) => a[0]), ["pausar", "pausarCrono", "cancelar", "reiniciarCrono"])
  tempo.poner({ estado: "pausado", duracionMs: 1000 })
  pulsar(temporizador)
  assert.deepEqual(anotado(), [["continuar"]])
  alDuracion(90_000)
  assert.deepEqual(anotado(), [["duracion", 90_000]])
  tempo.poner({ estado: "parado", duracionMs: 90_000 })
  assert.equal(duracion, 90_000, "parado, el campo recupera la duración guardada")
  visible.poner(false)
  assert.equal(relojes.size, 0, "oculto no queda ningún tic")
  visible.poner(true)
  vencer()
  assert.ok(relojes.size > 0, "el reloj sigue programándose")
  desmontar()
  assert.equal(relojes.size, 0)
})

test("alarmas: nueva, editar, activar y eliminar; activas primero", { skip: sinAgs }, () => {
  relojes.clear()
  crono.poner({ estado: "parado" })
  const v = m.VistaReloj({ visible })
  const lista = porClase(v, "reloj-lista-alarmas")[0]
  assert.ok(textos(lista, false).includes("No hay alarmas"))
  const b = { id: "b", hora: "09:00", etiqueta: "  ", activa: true }
  const a = { id: "a", hora: "07:00", etiqueta: "Gimnasio", activa: false }
  alarmas.poner([a, b])
  vencer()
  const filas = () => porClase(lista, "reloj-alarma")
  assert.deepEqual(filas().map((f) => textos(f, false)[0]), ["09:00", "07:00"])
  assert.ok(textos(filas()[0], false).includes("Alarma"))
  assert.ok(textos(lista, false).includes("Desactivadas"))
  anotado()
  const [editar, eliminar] = porClase(filas()[1], "cal-icon-btn")
  pulsar(porClase(filas()[1], "qs-toggle")[0])
  pulsar(eliminar)
  assert.deepEqual(anotado(), [["alternar", "a"], ["eliminar", "a"]])
  pulsar(editar)
  assert.equal(formulario.props.alarma, a)
  formulario.props.alCerrar()
  assert.equal(formulario, null)
  pulsar(porClase(v, "reloj-nueva-alarma")[0])
  assert.equal(formulario.props.alarma, null)
  desmontar()
  assert.equal(formulario, null)
  alarmas.poner([])
  assert.equal(relojes.size, 0)
})
