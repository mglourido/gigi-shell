// Ajustes > Apps de inicio: probar, quitar, activar, escritorio, silencioso, añadir desde el catálogo
// o a mano. El servicio es un doble: aquí no se lanza ninguna app.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { cargarComunes, encendido, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/inicio.json" with { type: "json" }

const app = (id: string, extra = {}) => ({ id, nombre: `Nombre ${id}`, comando: `orden-${id}`, icono: "", activo: true,
  escritorio: 0, silencioso: false, ...extra })
const lista = estado([app("uno"), app("dos", { activo: false, escritorio: 3 })])
const catalogo = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, nombre: `Cat ${i}`, comando: `cat-${i}`, icono: "" }))
catalogo[0].comando = "orden-uno"

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/aplicaciones/appsInicio": {
      ESCRITORIO_ACTIVO: 0, ESCRITORIO_MAX: 3, appsInicio: lista,
      alternarAppInicio: espia("alternar"), alternarSilencioAppInicio: espia("silencio"),
      anadirAppInicio: espia("anadir", (a: any) => a.comando.trim() !== ""),
      fijarEscritorioAppInicio: espia("escritorio"), probarAppInicio: espia("probar"), quitarAppInicio: espia("quitar"),
    },
    "ags/modulos/ajustes/inicio/catalogoApps": {
      catalogoAppsInstaladas: () => catalogo, iconoDesdeCadena: () => null,
      filtrarAppsInstaladas: (c: any[], q: string, n: number) => c.filter((a) => a.nombre.includes(q)).slice(0, n),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/inicio/SeccionAppsInicio.tsx", { dobles: comunes })
}

const fila = (v: any, nombre: string) => porClase(v, "dev-row")
  .find((f) => textos(f, false).includes(nombre) && porClase(f, "sp-rule-del").length === 1)!

test("cada botón de una app actúa sobre ella", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const uno = fila(v, "Nombre uno")
  pulsar(porClase(uno, "account-secondary-btn")[0])
  pulsar(porClase(uno, "sp-rule-del")[0])
  const [activar, silencioso] = porClase(uno, "qs-toggle")
  assert.equal(encendido(activar), true)
  pulsar(activar)
  assert.deepEqual(anotado(), [["probar", "uno"], ["quitar", "uno"], ["alternar", "uno"]])
  const [menos, mas] = porClase(uno, "sp-step-btn")
  assert.equal(valor(menos.props.sensitive), false, "en «activo» no baja más")
  assert.equal(valor(silencioso.props.sensitive), false, "silencioso necesita un escritorio fijo")
  pulsar(mas)
  assert.deepEqual(anotado(), [["escritorio", "uno", 1]])
  lista.poner([app("uno", { escritorio: 3, silencioso: true }), lista()[1]])
  assert.equal(valor(mas.props.sensitive), false, "tope")
  assert.equal(valor(silencioso.props.sensitive), true)
  assert.equal(encendido(silencioso), true)
  pulsar(silencioso)
  pulsar(menos)
  assert.deepEqual(anotado(), [["silencio", "uno"], ["escritorio", "uno", 2]])
  assert.equal(textos(fila(v, "Nombre dos")).includes(t.lista.escritorio), false, "apagada no enseña escritorio")
  desmontar()
})

test("desde el catálogo: buscar, pasar de página y no repetir", { skip: sinAgs }, () => {
  lista.poner([app("uno")])
  const v = m.default()
  anotado()
  const mas = () => porClase(v, "account-secondary-btn").filter((b) => textos(b, false).includes("󰐕"))
  const enPantalla = () => textos(v).filter((x) => x.startsWith("Cat "))
  const primera = enPantalla()
  assert.ok(primera.length > 0 && primera.length < 30, "paginado")
  assert.equal(valor(mas()[0].props.sensitive), false, "ya está en la lista")
  pulsar(mas()[1])
  assert.deepEqual(anotado(), [["anadir", { nombre: "Cat 1", comando: "cat-1", icono: "" }]])
  pulsar(boton(v, "›"))
  assert.notDeepEqual(enPantalla(), primera)
  const e = entrada(v, t.buscador.marcador)
  e.set_text("Cat 11")
  assert.deepEqual(enPantalla(), ["Cat 11"], "buscar vuelve a la primera página")
  e.set_text("nada de nada")
  assert.ok(textos(v).includes(t.buscador.sinResultados))
  desmontar()
})

test("a mano: solo borra las casillas si se pudo añadir", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const nombre = entrada(v, t.manual.marcadorNombre)
  const comando = entrada(v, t.manual.marcadorComando)
  nombre.set_text("Mi app")
  pulsar(boton(v, t.manual.anadir))
  assert.equal(nombre.texto, "Mi app")
  comando.set_text("mi-orden --x")
  comando.props.onActivate()
  assert.deepEqual(anotado(), [["anadir", { nombre: "Mi app", comando: "" }], ["anadir", { nombre: "Mi app", comando: "mi-orden --x" }]])
  assert.deepEqual([nombre.texto, comando.texto], ["", ""])
  nombre.set_text("Otra")
  nombre.props.onActivate()
  assert.deepEqual(anotado(), [["anadir", { nombre: "Otra", comando: "" }]], "Intro en el nombre también añade")
  desmontar()
})
