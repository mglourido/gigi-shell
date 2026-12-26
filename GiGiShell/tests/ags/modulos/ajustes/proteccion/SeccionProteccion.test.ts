// Ajustes > Protección de archivos (guardián): el interruptor según el estado del servicio, reiniciar,
// los modos por defecto de cada categoría y el diálogo de «Proteger archivos». El servicio y el
// diálogo son dobles: no se protege nada de verdad.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, encendido, estado, interruptor, junto } from "../_comunes.ts"
import textosProteccion from "../../../../../ags/textos/ajustes/proteccion.json" with { type: "json" }

const t = textosProteccion.seccion
const servicio = estado("activo")
const conectado = estado(true)
const porDefecto = estado({ busqueda: "permitir" } as Record<string, string>)
const error = estado(null as string | null)
const ficheros = estado([] as any[])
let elegidos: string[] | "cancelado" = []

let m: any
if (!sinAgs) {
  class FileDialog {
    open_multiple(_p: unknown, _c: unknown, fn: (d: unknown, r: unknown) => void) { fn(this, {}) }
    open_multiple_finish() {
      if (elegidos === "cancelado") throw new Error("cancelado")
      const rutas = elegidos
      return { get_n_items: () => rutas.length, get_item: (i: number) => ({ get_path: () => rutas[i] }) }
    }
  }
  const comunes = await cargarComunes({
    "ags/gtk4": { Gtk: new Proxy({ FileDialog } as any, {
      get: (o, p: string) => p in o ? o[p] : (globalThis as any).__universal(`Gtk.${p}`),
    }) },
    "ags/estado/shell": { withPrivilegedPrompt: (fn: () => unknown) => { espia("privilegiado")(); return fn() } },
    "ags/servicios/seguridad/guardian": {
      activar: espia("activar"), desactivar: espia("desactivar"), reiniciar: espia("reiniciar"),
      refrescarEstado: espia("refrescar"), proteger: espia("proteger"), fijarCategoria: espia("categoria"),
      categoriasPorDefecto: porDefecto, conectado, denegadosSemana: estado(3), estadoServicio: servicio,
      ficheros, ultimoError: error,
    },
  })
  const ruta = "ags/modulos/ajustes/proteccion"
  comunes[`${ruta}/SelectorModo`] = await cargarTsx(`${ruta}/SelectorModo.tsx`, { dobles: comunes })
  m = await cargarTsx(`${ruta}/SeccionProteccion.tsx`, { dobles: comunes })
}

test("al abrirse consulta el estado; el interruptor activa o desactiva según esté", { skip: sinAgs }, () => {
  anotado()
  const v = m.default()
  assert.deepEqual(anotado(), [["refrescar"]])
  const sw = () => interruptor(v, t.estado.interruptor)
  assert.equal(encendido(sw()), true)
  alternar(v, t.estado.interruptor)
  servicio.poner("apagado")
  assert.equal(encendido(sw()), false)
  alternar(v, t.estado.interruptor)
  assert.deepEqual(anotado(), [["desactivar"], ["activar"]])
  for (const [estadoServicio, motivo] of [
    ["no-instalado", t.estado.noInstalado], ["sin-bpf", t.estado.sinBpf], ["caido", t.estado.caido],
  ]) {
    servicio.poner(estadoServicio)
    assert.equal(valor(sw().props.sensitive), false, `${estadoServicio}: no se puede conmutar`)
    assert.ok(textos(v).includes(motivo), estadoServicio)
    assert.equal(textos(v).includes(t.estado.reiniciar), estadoServicio === "caido")
  }
  pulsar(boton(v, t.estado.reiniciar))
  assert.deepEqual(anotado(), [["reiniciar"]])
  servicio.poner("activo")
  conectado.poner(false)
  assert.ok(textos(v).includes(t.estado.conectando) && textos(v).includes(t.archivos.sinConexion))
  conectado.poner(true)
  error.poner("denegado de prueba")
  assert.ok(textos(v).includes("denegado de prueba"))
  error.poner(null)
  desmontar()
})

test("modos por defecto: cada categoría guarda el suyo y repetir el actual no hace nada", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const opcion = (categoria: string, modo: string) =>
    junto(v, categoria, (n) => n.tipo === "button" && textos(n, false).includes(modo))
  const cat = t.categorias.busqueda
  assert.ok(tiene(opcion(cat, t.modos.permitir), "active"))
  pulsar(opcion(cat, t.modos.permitir))
  assert.deepEqual(anotado(), [])
  pulsar(opcion(cat, t.modos.silencio))
  assert.ok(tiene(opcion(t.categorias.copias, t.modos.preguntar), "active"), "sin valor: preguntar")
  pulsar(opcion(t.categorias.copias, t.modos.permitir))
  assert.deepEqual(anotado(), [["categoria", null, "busqueda", "silencio"], ["categoria", null, "copias", "permitir"]])
  desmontar()
})

test("«Proteger archivos» protege lo elegido con el panel apartado; cancelar no protege nada", { skip: sinAgs }, async () => {
  const v = m.default()
  anotado()
  const proteger = async (rutas: typeof elegidos) => {
    elegidos = rutas
    pulsar(boton(v, t.archivos.proteger))
    await new Promise((r) => setImmediate(r))
    return anotado()
  }
  assert.deepEqual(await proteger(["/inventado/a", "/inventado/b"]),
    [["privilegiado"], ["proteger", "/inventado/a"], ["proteger", "/inventado/b"]])
  assert.deepEqual(await proteger("cancelado"), [["privilegiado"]])
  desmontar()
})
