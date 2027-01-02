// El indicador de CPU/RAM: clic abre el top de procesos, clic derecho abre btop, y el sondeo solo
// vive mientras la barra se ve o el menú está abierto.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, creados, emitir, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar, deTipo } from "../../../_dobles.ts"

const [cpu, ponerCpu] = createState("proc-a 10%")
const [ram] = createState("proc-b 1G")
const [uso, ponerUso] = createState(7)
const [gib] = createState("3.1")
const [refrescar, ponerRefrescar] = createState(true)
let metricas = 0, detalle = 0, retenciones = 0
let aperturasMonitor = 0

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/sistema/Recursos.tsx", {
  dobles: {
    "ags/gtk4": { Gdk: { BUTTON_PRIMARY: 1, BUTTON_SECONDARY: 3 } },
    "ags/estado/shell": { panelAutoClose: () => ({ onEnter() {}, onLeave() {}, dispose() {} }) },
    "ags/servicios/sistema/recursos": {
      adquirirDetalleProcesos: () => { detalle++; return () => { detalle-- } },
      adquirirMetricas: () => { metricas++; return () => { metricas-- } },
      procesoCpu: cpu, procesoRam: ram, ramUsadaGiB: gib, usoCpu: uso,
    },
    "ags/servicios/sistema/monitorRecursos": { abrirMonitorDeRecursos: async () => { aperturasMonitor++ } },
    "ags/modulos/barra/componentes/anclaBarra": { colgarDeBarra() {} },
  },
})

const visibilidad = { refrescar, retenerPorMenu: () => { retenciones++; return () => { retenciones-- } } }
const popovers = () => creados.filter((w) => w.llamadas.some(([n]: [string]) => n === "popup"))
const textosDe = (w: any): string[] => [w.props.label, ...w.hijos.flatMap(textosDe)].filter(Boolean)

test("enseña los porcentajes y deja de sondear con la barra oculta", { skip: sinAgs }, () => {
  const w = m.default({ visibilidad })
  assert.equal(metricas, 1)
  assert.ok(textos(w).includes("7%") && textos(w).includes("3.1G"))
  ponerUso(95)
  assert.ok(textos(w).includes("95%"))
  ponerRefrescar(false)
  assert.equal(metricas, 0)
  ponerRefrescar(true)
  assert.equal(metricas, 1)
  desmontar()
  assert.equal(metricas, 0)
})

test("clic abre y cierra el top de procesos; se actualiza en vivo", { skip: sinAgs }, () => {
  const w = m.default({ visibilidad })
  const izquierdo = deTipo(w, "Gtk.GestureClick")[0]
  izquierdo.props.onPressed({ get_widget: () => w })
  const [pop] = popovers()
  assert.deepEqual([detalle, retenciones], [1, 1])
  assert.ok(textosDe(pop.hijos[0]).includes("proc-a 10%"))
  ponerCpu("proc-c 50%")
  const etiquetas = creados.filter((e) => e.llamadas.some(([n, a]: [string, unknown[]]) => n === "set_label" && a[0] === "proc-c 50%"))
  assert.equal(etiquetas.length, 1)
  izquierdo.props.onPressed({ get_widget: () => w })
  assert.ok(pop.llamadas.some(([n]: [string]) => n === "popdown"))
  emitir(pop, "closed")
  assert.deepEqual([detalle, retenciones], [0, 0])
  izquierdo.props.onPressed({ get_widget: () => w })
  desmontar()
  assert.deepEqual([detalle, retenciones, metricas], [0, 0, 0], "desmontar con el menú abierto lo suelta todo")
})

test("clic derecho abre btop en una terminal flotante", { skip: sinAgs }, () => {
  const w = m.default({ visibilidad })
  aperturasMonitor = 0
  deTipo(w, "Gtk.GestureClick")[1].props.onPressed()
  assert.equal(aperturasMonitor, 1, "el clic delega el lanzamiento al servicio de sistema")
  desmontar()
})
