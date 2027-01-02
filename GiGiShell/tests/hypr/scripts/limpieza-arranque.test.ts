// El script que borra sin nadie delante, ejecutado de verdad con un limpiador falso: qué acciones
// llegan a pedirse y cuándo. Comparte JSON con ags/servicios/disco/{preferencias,registroLimpieza}.ts.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { consolaAislada, RAIZ } from "../../ags/servicios/energia/_falsos.ts"
import { ACCIONES, ACCIONES_AUTOMATIZABLES } from "../../../ags/servicios/disco/catalogo.ts"

const c = consolaAislada(["jq", "mkdir", "cat", "tail", "tr", "numfmt"])
after(c.borrar)
const registro = join(c.casa, "limpiador.log")
const salida = join(c.casa, "resultado.json")
c.escribir(".local/bin/gigishell-almacenamiento", `#!/bin/sh\necho "$*" >> '${registro}'\ncat '${salida}'\n`)
chmodSync(join(c.casa, ".local/bin/gigishell-almacenamiento"), 0o755)
const responder = (resultados: object[]) => c.escribir("resultado.json", JSON.stringify(resultados))
responder([])
c.anotar("notify-send")
c.escribir("hypr/scripts/lib/notif.sh", readFileSync(join(RAIZ, "hypr/scripts/lib/notif.sh"), "utf8"))
const disco = (uso: number) => c.falso("df", `echo ' ${uso}%'`)
const marcas = (ultima: number, ultimaAuto: number, ultimaManual: number) =>
  c.escribir(".cache/gigishell/limpieza.json", JSON.stringify({ ultima, ultimaAuto, ultimaManual }))
const olvidar = () => rmSync(registro, { force: true })

const estado = () => JSON.parse(readFileSync(join(c.casa, ".cache/gigishell/limpieza.json"), "utf8"))
const pedidas = () => (existsSync(registro) ? readFileSync(registro, "utf8").trim().split("\n") : [])
const config = (extra: object) => c.escribir("gigishell/almacenamiento.json", JSON.stringify({
  auto: true, notificar: false,
  acciones: Object.fromEntries(ACCIONES.map((a) => [a.id, true])), ...extra,
}))
const correr = (...args: string[]) => c.ejecutar("hypr/scripts/limpieza-arranque.sh", ...args)
const saltar = c.faltan.length ? `faltan ${c.faltan.join(", ")}` : false

test("sin configuración, rota o con auto apagado no se borra nada", { skip: saltar }, () => {
  correr("--ahora")
  c.escribir("gigishell/almacenamiento.json", "{ roto")
  correr()
  config({ auto: false })
  correr()
  assert.deepEqual(pedidas(), [])
})

test("aunque el JSON marque todo, el lote es exactamente el automatizable", { skip: saltar }, () => {
  config({})
  correr()
  assert.equal(pedidas().length, 1)
  const [verbo, ...lote] = pedidas()[0].split(" ")
  assert.equal(verbo, "limpiar")
  assert.deepEqual(lote.sort(), [...ACCIONES_AUTOMATIZABLES].sort())
  assert.ok(estado().ultimaAuto > 0)
  assert.equal(estado().ultima, estado().ultimaAuto)
  assert.equal(estado().ultimaManual, 0)
})

test("dentro del intervalo no repite; «Ejecutar ahora» sí, y se anota como manual", { skip: saltar }, () => {
  const auto = estado().ultimaAuto
  correr()
  assert.equal(pedidas().length, 1)
  correr("--ahora")
  assert.equal(pedidas().length, 2)
  assert.equal(estado().ultimaAuto, auto)
  assert.ok(estado().ultimaManual > 0)
})

test("una configuración que no se entiende avisa en vez de callar", { skip: saltar }, () => {
  const antes = pedidas()
  for (const roto of ["{ roto", "[]", ""]) {
    c.escribir("gigishell/almacenamiento.json", roto)
    assert.match(correr().ordenes, /limpieza\.config-ilegible/, JSON.stringify(roto))
  }
  // Una caché de estado rota no es culpa de la configuración.
  config({ auto: false })
  c.escribir(".cache/gigishell/limpieza.json", "{ roto")
  assert.equal(correr().ordenes, "")
  assert.deepEqual(pedidas(), antes)
})

test("con el disco holgado, nada automatizable o sin `auto` no limpia ni consume el intervalo", { skip: saltar }, () => {
  olvidar()
  disco(40)
  const casos = [
    () => config({ umbralUso: 80 }),
    () => config({ acciones: { cacheSombreadores: true } }),
    () => c.escribir("gigishell/almacenamiento.json", JSON.stringify({ acciones: { cachePaquetes: true } })),
  ]
  for (const preparar of casos) {
    preparar()
    marcas(0, 0, 0)
    correr()
    assert.deepEqual(pedidas(), [])
    assert.equal(estado().ultima, 0)
  }
})

test("al pasar el umbral limpia y avisa con lo borrado, salvo con notificar=false", { skip: saltar }, () => {
  olvidar()
  disco(95)
  responder([{ estado: "ok", liberado: 1048576, recuperado: 524288 }])
  config({ umbralUso: 80 })
  marcas(0, 7, 9)
  assert.equal(correr().ordenes, "")
  assert.equal(pedidas().length, 1)
  assert.ok(estado().ultimaAuto > 7)
  assert.equal(estado().ultimaManual, 9)

  config({ umbralUso: 80, notificar: true })
  marcas(0, 7, 9)
  const { ordenes } = correr()
  assert.match(ordenes, /x-gigishell-event:limpieza\.completada/)
  assert.match(ordenes, /Se han borrado 1 MiB\./)
  assert.match(ordenes, /En disco se han recuperado 512 KiB/)

  responder([{ estado: "ok", liberado: 1048576, recuperado: 1048576 }])
  marcas(0, 7, 9)
  assert.doesNotMatch(correr().ordenes, /En disco/)
})

test("`reintentar` devuelve la marca automática; «Ejecutar ahora» ignora auto y umbral y la conserva", { skip: saltar }, () => {
  olvidar()
  disco(40)
  responder([{ estado: "omitida", liberado: 0, reintentar: true }])
  config({})
  marcas(12, 10, 8)
  correr()
  assert.equal(pedidas().length, 1)
  assert.deepEqual(estado(), { ultima: 12, ultimaAuto: 10, ultimaManual: 8 })

  config({ auto: false, umbralUso: 99 })
  correr("--ahora")
  assert.equal(pedidas().length, 2)
  assert.ok(estado().ultima > 12)
  assert.ok(estado().ultimaManual > 8)
  assert.equal(estado().ultimaAuto, 10)
})
