// Estado de Ajustes > Almacenamiento compartido entre vistas: cuándo se reanaliza y qué se
// libera al cerrar.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular, turno } from "../../../servicios/energia/_falsos.ts"

const limpiezas: (() => void)[] = []
const [revisionLimpieza, revisar] = createState(0)
let analisisPedidos = 0, revisados = 0, caducadas = 0
let terminarAnalisis: (v: any) => void = () => {}
let cache: any = null
let terminarLimpieza: (r: any) => void = () => {}
const marcas: string[] = []
let autolimpiar: () => Promise<void> = async () => {}
const VACIO = { epoch: 0, discos: [] as string[] }
simular({
  ags: { createState, onCleanup: (f: () => void) => limpiezas.push(f) },
  "../../../servicios/disco/catalogo": { analisisCaducado: (e: number, ahora: number) => ahora - e > 100 },
  "../../../servicios/disco/preferencias": { revisionLimpieza, limpiarAhora: () => autolimpiar() },
  "../../../servicios/disco/analisis": {
    ANALISIS_VACIO: VACIO, leerCache: () => cache,
    analizar: () => { analisisPedidos++; return new Promise((r) => { terminarAnalisis = r }) },
  },
  "../../../servicios/disco/alerta": { revisarDiscos: () => revisados++ },
  "../../../servicios/disco/limpieza": { ejecutarLimpieza: () => new Promise((r) => { terminarLimpieza = r }) },
  "../../../servicios/disco/registroLimpieza": {
    marcarLimpiezaManual: () => marcas.push("manual"), releerRegistroLimpieza: () => marcas.push("releer"),
  },
})
let ahora = 10_000
Date.now = () => ahora * 1000
const a = await import("../../../../../ags/modulos/ajustes/disco/usarAnalisis.ts")
const l = await import("../../../../../ags/modulos/ajustes/disco/usarLimpiezas.ts")
const cerrar = async () => { limpiezas.splice(0).forEach((f) => f()); await turno() }

test("usa la caché reciente sin reanalizar y la suelta al cerrar", async () => {
  cache = { epoch: ahora - 10, discos: ["c"] }
  const [analisis] = a.usarAnalisis()
  assert.deepEqual([analisis.get(), analisisPedidos], [cache, 0])
  await cerrar()
  assert.equal(analisis.get(), VACIO)
})

test("caducado se reanaliza; lo pedido durante un análisis se hace al acabar", async () => {
  cache = { epoch: ahora - 500, discos: [] }
  const [analisis, analizando, refrescar] = a.usarAnalisis()
  assert.deepEqual([analisisPedidos, analizando.get()], [1, true])
  refrescar(); revisar(1)
  assert.equal(analisisPedidos, 1)
  terminarAnalisis({ epoch: ahora, discos: ["1"] }); await turno(); await turno()
  assert.equal(analisisPedidos, 2)
  terminarAnalisis({ epoch: ahora, discos: ["2"] }); await turno(); await turno()
  assert.deepEqual([analisis.get().discos, analizando.get(), revisados], [["2"], false, 2])
  await cerrar()
  revisar(2)
  assert.equal(analisisPedidos, 2, "cerrado no vigila las preferencias")
})

test("caducar con la vista cerrada reanaliza al volver", async () => {
  cache = { epoch: ahora, discos: [] }
  a.caducarAnalisis()
  assert.equal(analisisPedidos, 2)
  a.usarAnalisis()
  assert.equal(analisisPedidos, 3)
  terminarAnalisis(cache); await turno(); await turno()
  await cerrar()
})

test("limpiar: no se repite en curso y solo un éxito caduca el análisis", async () => {
  const { ocupadas, resultados, ejecutar } = l.usarLimpiezas()
  ejecutar("cache" as any); ejecutar("cache" as any)
  assert.equal(ocupadas.get().size, 1)
  terminarLimpieza({ estado: "error" }); await turno()
  assert.deepEqual([ocupadas.get().size, resultados.get().get("cache" as any)?.estado, marcas], [0, "error", []])
  ejecutar("cache" as any)
  assert.equal(resultados.get().size, 0, "el resultado anterior se retira")
  terminarLimpieza({ estado: "ok" }); await turno()
  assert.deepEqual(marcas, ["manual"])
  await cerrar()
  assert.equal(resultados.get().size, 0)
})

test("la autolimpieza manual no se solapa y refresca el registro aunque falle", async () => {
  marcas.length = 0
  let veces = 0, fallar!: (e: Error) => void
  autolimpiar = () => { veces++; return new Promise((_r, x) => { fallar = x }) }
  l.ejecutarAutolimpieza(); l.ejecutarAutolimpieza()
  assert.deepEqual([veces, l.autolimpiezaEnCurso.get()], [1, true])
  fallar(new Error("x")); await turno(); await turno()
  assert.deepEqual([l.autolimpiezaEnCurso.get(), marcas], [false, ["releer"]])
})
