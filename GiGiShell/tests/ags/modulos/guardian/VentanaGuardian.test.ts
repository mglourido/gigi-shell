// La pregunta del guardián de archivos: qué respuesta manda cada botón, que no se puedan pulsar al
// instante de aparecer y que a un intérprete nunca se le pueda conceder «siempre».
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { arbol, createState, porClase, prop, pulsar, textos } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { sinRestos } from "../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 })

const [preguntas, ponerPreguntas] = createState([] as any[])
const [denegados, ponerDenegados] = createState([] as any[])
const [resumen, ponerResumen] = createState(0)
const hecho: unknown[][] = []
const anotar = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }

const m = sinAgs ? null : await cargarTsx("ags/modulos/guardian/VentanaGuardian.tsx", {
  dobles: {
    "ags/servicios/seguridad/guardian": {
      preguntas, denegados, resumen, responder: anotar("responder"), conceder: anotar("conceder"),
      descartarDenegado: anotar("descartarDenegado"), descartarResumen: anotar("descartarResumen"),
    },
    "ags/modulos/ajustes/preferences": { barTopMargin: () => 46 },
  },
})
const ventana = m?.default({})

const pregunta = (extra: object = {}) => ({
  id: 7, programa: "/usr/bin/copiador", pid: 123, ruta: "/datos/inventados/claves.txt", operacion: "leer",
  interprete: false, cambiado: false, script: null, caduca: Date.now() + 30_000, ...extra,
})
const tarjetas = () => arbol(ventana, true).filter((n) => n.clases?.has("guardian-tarjeta"))
const botones = (t: any) => arbol(t, true).filter((n) => n.tipo === "button")
const rotulo = (b: any) => textos(b).join()

test("solo se ve con algo que preguntar o avisar", { skip: sinAgs }, () => {
  assert.equal(prop(ventana, "visible"), false)
  ponerPreguntas([pregunta()])
  assert.equal(prop(ventana, "visible"), true)
  ponerPreguntas([])
  ponerResumen(2)
  assert.equal(prop(ventana, "visible"), true)
  ponerResumen(0)
  assert.equal(prop(ventana, "visible"), false)
})

test("los botones nacen insensibles y se activan a los 0,6 s", { skip: sinAgs }, () => {
  ponerPreguntas([pregunta()])
  const t = tarjetas()[0]
  assert.deepEqual(botones(t).map((b) => prop(b, "sensitive")), [false, false, false])
  mock.timers.tick(599)
  assert.equal(prop(botones(t)[0], "sensitive"), false)
  mock.timers.tick(1)
  assert.deepEqual(botones(t).map((b) => prop(b, "sensitive")), [true, true, true])
  ponerPreguntas([])
})

test("cada botón responde con su alcance, y la tarjeta cuenta los segundos que quedan", { skip: sinAgs }, () => {
  ponerPreguntas([pregunta()])
  const t = tarjetas()[0]
  const cuenta = () => prop(porClase(t, "guardian-cuenta")[0], "label")
  const antes = cuenta()
  mock.timers.tick(10_000)
  assert.notEqual(cuenta(), antes)
  assert.match(cuenta(), /20/)
  hecho.length = 0
  for (const b of botones(t)) pulsar(b)
  assert.deepEqual(hecho, [["responder", 7, "denegar"], ["responder", 7, "proceso"], ["responder", 7, "siempre"]])
  ponerPreguntas([])
})

test("a un intérprete no se le ofrece «siempre», ni preguntando ni ya denegado", { skip: sinAgs }, () => {
  ponerPreguntas([pregunta({ id: 8, interprete: true, script: "copia.py" })])
  assert.equal(botones(tarjetas()[0]).length, 2)
  ponerPreguntas([])
  const base = { programa: "/usr/bin/python3", ruta: "/datos/inventados/a", operacion: "borrar" }
  ponerDenegados([{ ...base, clave: "i", interprete: true }, { ...base, clave: "q", programa: "?", interprete: false }])
  assert.deepEqual(tarjetas().map((t) => botones(t).length), [1, 1])
  ponerDenegados([])
})

test("«permitir siempre» tras una denegación concede y descarta el aviso", { skip: sinAgs }, () => {
  ponerDenegados([{ clave: "k", programa: "/usr/bin/borrador", ruta: "/datos/inventados/a", operacion: "borrar", interprete: false }])
  const [vale, permitir] = botones(tarjetas()[0])
  hecho.length = 0
  pulsar(permitir)
  assert.deepEqual(hecho, [["conceder", "/datos/inventados/a", "/usr/bin/borrador", "borrar"], ["descartarDenegado", "k"]])
  hecho.length = 0
  pulsar(vale)
  assert.deepEqual(hecho, [["descartarDenegado", "k"]])
  ponerDenegados([])
})

test("el resumen de avisos acumulados se descarta con su botón", { skip: sinAgs }, () => {
  ponerResumen(3)
  hecho.length = 0
  pulsar(botones(tarjetas()[0])[0])
  assert.deepEqual(hecho.map((h) => h[0]), ["descartarResumen"])
  ponerResumen(0)
})

test("tres tarjetas como mucho, con las preguntas por delante de los avisos y del resumen", { skip: sinAgs }, () => {
  const denegado = (clave: string) =>
    ({ clave, programa: "/bin/x", ruta: `/datos/${clave}`, operacion: "mover", interprete: false })
  ponerResumen(4)
  ponerDenegados([denegado("a"), denegado("b"), denegado("c")])
  ponerPreguntas([pregunta({ id: 1 }), pregunta({ id: 2 })])
  assert.equal(tarjetas().filter((t) => t.clases.has("denegado")).length, 1)
  assert.equal(tarjetas().length, 3)
  ponerPreguntas([1, 2, 3, 4].map((id) => pregunta({ id: id + 10 })))
  assert.equal(tarjetas().filter((t) => t.clases.has("denegado")).length, 0)
  ponerPreguntas([]); ponerDenegados([]); ponerResumen(0)
})

test("la ventana de un monitor que se va no deja suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => m.default({}))
})
