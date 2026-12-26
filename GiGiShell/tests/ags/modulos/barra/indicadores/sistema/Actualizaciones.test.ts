// Los iconos de actualizaciones: cuáles salen, qué enseña su menú y que «Actualizar» abra el comando
// en la terminal y cierre; al desmontar no queda ni menú ni barra retenida.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, creados, emitir, porClase, pulsar } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { anotado, desmontar, espia } from "../../../_dobles.ts"

const vacio = { kernel: [] as any[], gpu: [] as any[], watched: [] as any[], system: 0, systemSample: [] as string[], updateCmd: "" }
const [datos, poner] = createState(vacio)
let retenciones = 0
const visibilidad = { retenerPorMenu: () => { retenciones++; return () => { retenciones-- } } }

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/sistema/Actualizaciones.tsx", {
  dobles: {
    "ags/estado/shell": { panelAutoClose: () => ({ onEnter() {}, onLeave() {}, dispose: espia("dispose") }) },
    "ags/servicios/sistema/actualizaciones": { datosActualizaciones: datos },
    "ags/utilidades/abrirTerminal": { abrirEnTerminal: (...a: unknown[]) => { espia("terminal")(...a); return Promise.resolve() } },
    "ags/modulos/barra/componentes/anclaBarra": { colgarDeBarra() {} },
    "ags/modulos/barra/componentes/indicadorCapsula": { registrarIndicadorCapsula() {} },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  },
})

const iconos = (raiz: any) => raiz.hijos as any[]
const abiertos = () => creados.filter((w) => w.llamadas.some(([n]: [string]) => n === "popup"))
const textosDe = (w: any): string[] => [w.props.label, ...w.hijos.flatMap(textosDe)].filter(Boolean)

test("cada icono sale solo si su categoría tiene algo pendiente", { skip: sinAgs }, () => {
  const raiz = m.default({ visibilidad })
  const visibles = () => iconos(raiz).map((b) => b.props.visible())
  assert.deepEqual(visibles(), [false, false, false])
  poner({ ...vacio, system: 3 })
  assert.deepEqual(visibles(), [false, false, false], "los paquetes normales no avisan")
  poner({ ...vacio, kernel: [{ name: "linux-x" }], watched: [{ name: "app-x" }] })
  assert.deepEqual(visibles(), [true, false, true])
  assert.equal(iconos(raiz)[2].titulo(), "Actualización de paquete vigilado: app-x")
  desmontar()
})

test("el menú lista versiones y «Actualizar» abre el comando en la terminal y lo cierra", { skip: sinAgs }, () => {
  poner({
    ...vacio, kernel: [{ name: "linux-x", from: "1.0", to: "1.1" }], system: 5, systemSample: ["a", "b"],
    updateCmd: "paru -Syu",
  })
  const raiz = m.default({ visibilidad })
  const [kernel] = iconos(raiz)
  pulsar(kernel)
  const [pop] = abiertos()
  assert.equal(retenciones, 1, "la barra autoocultable no se esconde con el menú abierto")
  const texto = textosDe(pop.hijos[0]).join("\n")
  assert.match(texto, /linux-x\s+1\.0 → 1\.1/)
  assert.match(texto, /Otros: 5 paquetes/)
  assert.match(texto, /a, b, …/)
  anotado()
  const actualizar = porClase(pop.hijos[0], "upd-update-btn")[0]
  emitir(actualizar, "clicked")
  assert.deepEqual(anotado(), [["terminal", "paru -Syu", "updates"]])
  assert.ok(pop.llamadas.some(([n]: [string]) => n === "popdown"))
  emitir(pop, "closed")
  assert.equal(retenciones, 0)
  assert.ok(pop.llamadas.some(([n]: [string]) => n === "unparent"))

  // Sin comando no se abre ninguna terminal.
  poner({ ...vacio, kernel: [{ name: "linux-x" }] })
  pulsar(kernel)
  const otro = abiertos().at(-1)
  emitir(porClase(otro.hijos[0], "upd-update-btn")[0], "clicked")
  assert.deepEqual(anotado(), [])
  desmontar()
  assert.equal(retenciones, 0, "desmontar con el menú abierto suelta la barra")
  assert.ok(otro.llamadas.some(([n]: [string]) => n === "unparent"))
})

test("pulsar con el menú ya abierto lo cierra en vez de abrir otro", { skip: sinAgs }, () => {
  poner({ ...vacio, gpu: [{ name: "driver-x" }] })
  const raiz = m.default({ visibilidad })
  const gpu = iconos(raiz)[1]
  pulsar(gpu)
  const antes = abiertos().length
  pulsar(gpu)
  assert.equal(abiertos().length, antes)
  assert.ok(abiertos().at(-1).llamadas.some(([n]: [string]) => n === "popdown"))
  desmontar()
})
