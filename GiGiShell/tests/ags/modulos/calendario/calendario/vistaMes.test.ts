// El mes y la agenda del día: navegar, elegir día, crear, editar y borrar con confirmación. El estado
// del calendario es un doble: no se toca calendario.json.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const evento = (id: string, extra = {}) => ({ id, titulo: `Evento ${id}`, color: "azul", origen: "local", ...extra })
const fecha = estado("2030-03-05")
const agenda = estado([] as any[])
const hoy = estado("2030-03-05")
const indice = estado(new Map<string, any[]>())
const borrado = estado(null as string | null)
const celdas = estado(Array.from({ length: 42 }, (_, i) => ({ fecha: `dia-${i}`, dia: i + 1, delMes: i < 31 })))

let agendaDia: any, mes: any
if (!sinAgs) {
  const dobles: Record<string, any> = {
    "ags/modulos/calendario/estado": {
      fechaSeleccionada: fecha, agendaSeleccionada: agenda, hoyReactivo: hoy, cuadricula: celdas, indiceMes: indice,
      mesVisible: estado({ anio: 2030, mes: 3 }), borradoPendiente: borrado, abrirCreacion: espia("crear"),
      abrirEdicion: espia("editar"), eliminarEvento: espia("eliminar"), irAHoy: espia("hoy"),
      irAMesRelativo: espia("mes"), seleccionarFecha: espia("elegir"),
      establecerBorradoPendiente: (id: string | null) => { espia("pendiente")(id); borrado.poner(id) },
    },
    "ags/modulos/calendario/dominio/fechas": {
      formatearFechaLarga: (f: string) => `larga ${f}`, nombreMes: (m: number) => `mes${m}`, DIAS_SEMANA_CORTOS: ["L", "M", "X", "J", "V", "S", "D"],
    },
    "ags/modulos/calendario/dominio/tipos": { claseColor: (c: string) => `c-${c}`, esEditable: (e: any) => !e.soloLectura },
    "ags/modulos/calendario/dominio/agenda": { textoIntervalo: () => "10:00" },
  }
  const RUTA = "ags/modulos/calendario/calendario"
  const cargar = async (n: string) => (dobles[`${RUTA}/${n}`] = await cargarTsx(`${RUTA}/${n}.tsx`, { dobles }))
  await cargar("TarjetaEvento")
  await cargar("DiaCalendario")
  agendaDia = await cargar("AgendaDia")
  mes = await cargar("VistaMes")
}

test("mes: flechas, «Hoy», elegir día y marcas de cada celda", { skip: sinAgs }, () => {
  relojes.clear()
  const v = mes.VistaMes()
  anotado()
  const flechas = porClase(v, "cal-month-arrow")
  pulsar(flechas[0])
  pulsar(flechas[1])
  pulsar(porClase(v, "cal-hoy")[0])
  const dias = () => porClase(v, "cal-day-cell")
  assert.equal(dias().length, 42)
  pulsar(dias()[9])
  assert.deepEqual(anotado(), [["mes", -1], ["mes", 1], ["hoy"], ["elegir", "dia-9"]])
  indice.poner(new Map([["dia-0", ["1", "2", "3", "4", "5", "6", "7"].map((x) => evento(x))]]))
  hoy.poner("dia-1")
  fecha.poner("dia-2")
  vencer()
  assert.equal(dias().length, 42, "repinta sin duplicar")
  assert.ok(tiene(dias()[0], "con-eventos") && tiene(dias()[1], "today") && tiene(dias()[2], "selected"))
  assert.ok(tiene(dias()[40], "other-month"))
  assert.ok(textos(dias()[0], false).includes("+4"), "como mucho cuatro marcas, y el resto se cuenta")
  assert.equal(porClase(dias()[0], "cal-event-dot").length, 3)
  desmontar()
  assert.equal(celdas.poner(celdas().slice(1)), undefined)
  assert.equal(relojes.size, 0, "desmontado no programa repintados")
})

test("agenda: crear, editar, borrar en dos pasos y eventos de solo lectura", { skip: sinAgs }, () => {
  relojes.clear()
  fecha.poner("2030-03-05")
  hoy.poner("2030-03-05")
  const v = agendaDia.AgendaDia()
  assert.ok(textos(v, false).includes("Hoy · sin eventos") && textos(v, false).includes("Nada para este día"))
  anotado()
  pulsar(porClase(v, "primario")[0])
  assert.deepEqual(anotado(), [["crear", "2030-03-05"]])
  const uno = evento("a", { ubicacion: "Sala", descripcion: "Detalle" })
  agenda.poner([{ evento: uno }, { evento: evento("b", { soloLectura: true, origen: "google" }) }])
  vencer()
  const [fila, lectura] = porClase(v, "cal-agenda-event-row")
  assert.ok(textos(fila, false).includes("Detalle") && textos(fila, false).some((x) => x.includes("Sala")))
  assert.equal(valor(porClase(lectura, "cal-event-actions")[0].props.visible), false)
  assert.equal(valor(porClase(lectura, "cal-event-solo-lectura")[0].props.visible), true)
  const boton = (icono: string) => porClase(fila, "cal-icon-btn").find((b) => textos(b, false).includes(icono))
  pulsar(boton("󰏫"))
  pulsar(boton("󰆴"))
  assert.ok(tiene(porClase(fila, "cal-event-actions")[0], "confirmando"))
  pulsar(boton("✕"))
  pulsar(boton("󰆴"))
  pulsar(boton("Eliminar"))
  assert.deepEqual(anotado(), [["editar", uno], ["pendiente", "a"], ["pendiente", null], ["pendiente", "a"], ["eliminar", "a"]])
  borrado.poner(null)
  hoy.poner("otro")
  agenda.poner([{ evento: uno }])
  vencer()
  assert.ok(textos(v, false).includes("1 evento"))
  assert.equal(porClase(v, "cal-agenda-event-row").length, 1)
  desmontar()
  agenda.poner([])
  assert.equal(relojes.size, 0)
})
