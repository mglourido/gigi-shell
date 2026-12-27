// Ventanas por monitor: se montan al conectarlo y, al irse, se desechan su ámbito y sus ventanas.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../_tsx.ts"

const orden: string[] = []
let limpiezas: (() => void)[] = []
const m = sinAgs ? null : await cargarTsx("ags/servicios/pantalla/porMonitor.ts", {
  dobles: {
    ags: {
      createRoot: (fn: (desechar: () => void) => unknown) => {
        const propias: (() => void)[] = []
        limpiezas = propias
        return fn(() => propias.forEach((limpiar) => limpiar()))
      },
    },
  },
})

const ventanas: { destroy(): void }[] = []
const crearVentana = (nombre: string) => {
  const ventana = { destroy: () => { orden.push(`destruir ${nombre}`); ventanas.splice(ventanas.indexOf(ventana), 1) } }
  ventanas.push(ventana)
}
// Cada nombre es siempre el mismo objeto, como un Gdk.Monitor mientras está conectado.
const creados = new Map<string, any>()
const monitor = (nombre: string, ancho = 1920) => creados.get(nombre) ?? creados.set(nombre, {
  nombre, ancho, get_geometry() { return { width: this.ancho } },
  connect(_senal: string, fn: () => void) { this.listo = fn; return 1 },
}).get(nombre)
let monitores = [monitor("A")]
const salidas = { monitores: () => monitores, ventanas: () => ventanas }
const montar = ({ nombre }: { nombre: string }) => {
  orden.push(`montar ${nombre}`)
  crearVentana(`${nombre}1`)
  crearVentana(`${nombre}2`)
  limpiezas.push(() => orden.push(`limpiar ${nombre}`))
}

test("monta los monitores nuevos y desmonta solo los que se van", { skip: sinAgs }, () => {
  crearVentana("ajena")
  const sincronizar = m.seguirMonitores(salidas, montar)
  assert.deepEqual(orden.splice(0), ["montar A"])

  sincronizar()
  assert.deepEqual(orden, [], "sin cambios no se vuelve a montar")

  monitores = [monitor("A"), monitor("B")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["montar B"])

  monitores = [monitor("B")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["limpiar A", "destruir A1", "destruir A2"])
  assert.equal(ventanas.length, 3, "quedan la ajena y las dos de B")

  monitores = []
  sincronizar()
  assert.deepEqual(orden.splice(0), ["limpiar B", "destruir B1", "destruir B2"])
  monitores = [monitor("A")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["montar A"])
})

test("un fallo al montar no deja ventanas sin dueño ni impide el resto", { skip: sinAgs }, (t) => {
  t.mock.method(console, "error", () => {})
  ventanas.length = 0
  orden.length = 0
  monitores = [monitor("X"), monitor("Y")]
  const sincronizar = m.seguirMonitores(salidas, ({ nombre }: { nombre: string }) => {
    crearVentana(nombre)
    if (nombre === "X") throw new Error("roto")
  })
  assert.equal(ventanas.length, 2)
  monitores = []
  sincronizar()
  assert.equal(ventanas.length, 0)
})

test("un monitor sin medidas todavía se monta cuando las tiene", { skip: sinAgs }, () => {
  orden.length = 0
  const nuevo = monitor("C", 0)
  monitores = [nuevo]
  const sincronizar = m.seguirMonitores(salidas, montar)
  sincronizar()
  assert.deepEqual(orden.splice(0), [])
  nuevo.ancho = 2560
  nuevo.listo()
  assert.deepEqual(orden.splice(0), ["montar C"])
})
