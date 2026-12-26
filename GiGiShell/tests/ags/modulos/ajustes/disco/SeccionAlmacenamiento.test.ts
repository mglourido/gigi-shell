// Lo que Ajustes > Almacenamiento dice antes y después de limpiar: no puede anunciar «nada que
// liberar» tras mover gigas, ni dar por completa una estimación parcial.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { formatearBytes } from "../../../../../ags/servicios/disco/formato.ts"
import { formatearTexto } from "../../../../../ags/textos/formatear.ts"
import textos from "../../../../../ags/textos/ajustes/almacenamiento.json" with { type: "json" }

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/disco/SeccionAlmacenamiento.tsx", {
  exportar: ["textoEstimacion", "textoLiberable", "textoResultado", "aplicaFiltro"],
  dobles: { "ags/estado/shell": {} },
})

const GB = 1024 ** 3
const tamano = (b: number) => ({ tamano: formatearBytes(b) })
const resultado = (estado: string, extra: object = {}) =>
  m.textoResultado({ estado, liberado: 0, recuperado: null, mensaje: "", ...extra })

test("la estimación distingue «nada» de «al menos esto»", { skip: sinAgs }, () => {
  assert.equal(m.textoEstimacion({ bytes: 0, completa: true }), textos.auto.estimacionNada)
  assert.equal(m.textoEstimacion({ bytes: 0, completa: false }), formatearTexto(textos.auto.estimacionParcial, tamano(0)))
  assert.equal(m.textoEstimacion({ bytes: GB, completa: true }), formatearTexto(textos.auto.estimacion, tamano(GB)))
  assert.equal(m.textoEstimacion({ bytes: GB, completa: false }), formatearTexto(textos.auto.estimacionParcial, tamano(GB)))
})

test("lo que se liberaría: desconocido no es cero", { skip: sinAgs }, () => {
  assert.equal(m.textoLiberable(null), textos.seccion.liberariaDesconocido)
  assert.equal(m.textoLiberable(0), textos.seccion.liberariaNada)
  assert.equal(m.textoLiberable(GB), formatearTexto(textos.seccion.liberaria, tamano(GB)))
})

test("un `ok` sin liberar enseña su mensaje, y lo recuperado solo si difiere más de un 10 %", { skip: sinAgs }, () => {
  assert.equal(resultado("ok"), textos.estados.nada)
  assert.equal(resultado("ok", { mensaje: "5 GB a la papelera" }), "5 GB a la papelera")
  const liberado = formatearTexto(textos.estados.liberado, tamano(10 * GB))
  assert.equal(resultado("ok", { liberado: 10 * GB }), liberado)
  assert.equal(resultado("ok", { liberado: 10 * GB, recuperado: 9 * GB }), liberado)
  assert.equal(resultado("ok", { liberado: 10 * GB, recuperado: 5 * GB, mensaje: "Ojo." }),
    `${liberado} ${formatearTexto(textos.estados.recuperado, tamano(5 * GB))} Ojo.`)
})

test("cada estado que devuelve el script tiene su texto, y uno desconocido es un error", { skip: sinAgs }, () => {
  assert.equal(resultado("cancelado"), textos.estados.cancelado)
  assert.equal(resultado("sin-permisos"), textos.estados.sinPermisos)
  assert.equal(resultado("omitida", { mensaje: "m" }), formatearTexto(textos.estados.omitida, { mensaje: "m" }))
  for (const raro of ["error", "otra-cosa"]) {
    assert.equal(resultado(raro, { mensaje: "m" }), formatearTexto(textos.estados.error, { mensaje: "m" }))
  }
})

test("los filtros del catálogo de aplicaciones", { skip: sinAgs }, () => {
  const apps = [
    { explicito: true, origen: "repo" }, { explicito: false, origen: "repo" }, { explicito: true, origen: "aur" },
  ]
  const pasan = (f: string) => apps.map((a) => m.aplicaFiltro(a, f))
  assert.deepEqual(pasan("todas"), [true, true, true])
  assert.deepEqual(pasan("explicitas"), [true, false, true])
  assert.deepEqual(pasan("dependencias"), [false, true, false])
  assert.deepEqual(pasan("aur"), [false, false, true])
})
