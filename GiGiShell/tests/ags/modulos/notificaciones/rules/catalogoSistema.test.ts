import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import datos from "../../../../../ags/config/avisos-sistema.json" with { type: "json" }
import {
  anulaA, CATALOGO_SISTEMA, eventoSistema, idCanonico, validarCatalogo,
} from "../../../../../ags/modulos/notificaciones/rules/catalogoSistema.ts"
import { condicion } from "../../../../../ags/modulos/notificaciones/rules/condiciones/index.ts"
import { validateRule } from "../../../../../ags/modulos/notificaciones/rules/validate.ts"

const RAIZ = join(import.meta.dirname, "../../../../..")
const AJENAS = new Set(["@girs", "target", "__pycache__", "node_modules"])

function ficheros(carpeta: string, extension: RegExp): string[] {
  return readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((e) => {
    if (AJENAS.has(e.name)) return []
    const ruta = join(carpeta, e.name)
    return e.isDirectory() ? ficheros(ruta, extension) : extension.test(e.name) ? [ruta] : []
  })
}

/** El código de un fichero sin las líneas de comentario. */
const codigo = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8")
  .split("\n").filter((l) => !/^\s*(#|\/\/|--|\*|\/\*)/.test(l)).join("\n")

const VIGENTES_Y_ANTIGUOS = new Set(CATALOGO_SISTEMA.flatMap((e) => [e.id, ...e.antes]))
const PREFIJOS = [...new Set([...VIGENTES_Y_ANTIGUOS].map((id) => id.split(".")[0]))].join("|")
const ID = "[a-z0-9]+(?:[.-][a-z0-9]+)+"

/** id → primer fichero que lo emite. Los scripts de shell y eventd pueden pasar el id por
 *  variables o tablas, así que ahí se recoge cualquier texto con forma de id de una familia
 *  conocida; en el resto, solo lo que va en el hint. */
function emitidos(): Map<string, string> {
  const salida = new Map<string, string>()
  const anotar = (ruta: string, patron: RegExp, texto = codigo(ruta)) => {
    for (const m of texto.matchAll(patron)) if (!salida.has(m[1])) salida.set(m[1], ruta)
  }
  const hint = new RegExp(`x-gigishell-event:(${ID})`, "g")
  for (const ruta of ficheros("hypr", /\.(sh|py|lua)$/)) {
    anotar(ruta, hint)
    // En Lua `notificar` es otra cosa: un texto para quien depura, sin identidad.
    if (ruta.endsWith(".lua")) continue
    anotar(ruta, new RegExp(`\\bnotificar[ (]+"?(${ID})`, "g"))
    if (!ruta.endsWith(".sh")) continue
    // Fuera quedan los nombres de fichero o unidad que empiezan igual (gestos.sh, bluetooth.service).
    anotar(ruta, new RegExp(`(?<![\\w./$-])((?:${PREFIJOS})\\.(?!(?:sh|py|json|service|timer|conf|log)\\b)[a-z0-9]+(?:[.-][a-z0-9]+)*)(?![\\w$({])`, "g"))
  }
  for (const ruta of ficheros("eventd/src", /\.rs$/)) {
    // Los módulos de test de Rust usan ids inventados.
    anotar(ruta, new RegExp(`"((?:${PREFIJOS})\\.[a-z0-9]+(?:[.-][a-z0-9]+)*)"`, "g"), codigo(ruta).split("#[cfg(test)]")[0])
  }
  for (const ruta of ficheros("ags", /\.tsx?$/)) anotar(ruta, hint)
  return salida
}

test("el catálogo versionado no tiene errores", () => {
  assert.deepEqual(validarCatalogo(datos), [])
  // El cargador no se ha saltado ningún aviso.
  assert.equal(CATALOGO_SISTEMA.length, datos.categorias.flatMap((c) => c.avisos).length)
})

test("los efectos de fábrica de cada aviso se podrían guardar desde el editor", () => {
  for (const aviso of CATALOGO_SISTEMA) {
    const efectos = aviso.efectos ?? {}
    assert.deepEqual(validateRule({ match: {}, effects: efectos } as any), [], aviso.id)
    for (const id of efectos.conditions ?? []) assert.ok(condicion(id), `${aviso.id}: condición «${id}»`)
  }
})

test("todo id que emite un script, eventd o AGS está en el catálogo", () => {
  const huerfanos = [...emitidos()].filter(([id]) => !VIGENTES_Y_ANTIGUOS.has(id))
  assert.deepEqual(huerfanos, [])
})

test("todo aviso del catálogo tiene quien lo emita", () => {
  const vistos = emitidos()
  assert.ok(vistos.size > 50, `solo se han encontrado ${vistos.size} emisores`)
  const sinEmisor = CATALOGO_SISTEMA.filter((a) => ![a.id, ...a.antes].some((id) => vistos.has(id)))
  assert.deepEqual(sinEmisor.map((a) => `${a.id} (${a.origen})`), [])
})

test("consultas por id: anulaciones resueltas y los ids desconocidos pasan tal cual", () => {
  for (const aviso of CATALOGO_SISTEMA) {
    for (const otro of anulaA(aviso.id)) assert.ok(eventoSistema(otro), `${aviso.id} anula ${otro}`)
    for (const viejo of aviso.antes) assert.equal(idCanonico(viejo), aviso.id)
  }
  assert.equal(idCanonico("mi.script-propio"), "mi.script-propio")
  assert.equal(eventoSistema("mi.script-propio"), undefined)
  assert.deepEqual(anulaA("mi.script-propio"), [])
})

test("la validación detecta cada forma de romper el JSON", () => {
  const aviso = (id: string, extra: object = {}) => ({ id, nombre: id, origen: "x.sh", ...extra })
  const catalogo = (...avisos: unknown[]) => ({ categorias: [{ id: "c", nombre: "C", avisos }] })
  assert.deepEqual(validarCatalogo(catalogo(
    aviso("a.uno", { antes: ["a.viejo"] }), aviso("a.dos", { anula: ["a.viejo", "a.uno"] }),
  )), [])
  const rotos: unknown[] = [
    null,
    { categorias: {} },
    catalogo(),
    catalogo({ id: "a.uno" }),
    catalogo(aviso("Con Espacios")),
    catalogo(aviso("a.uno"), aviso("a.uno")),
    catalogo(aviso("a.uno"), aviso("a.dos", { antes: ["a.uno"] })),
    catalogo(aviso("a.uno", { anula: ["a.no-existe"] })),
    catalogo(aviso("a.uno", { efectos: { suppres: true } })),
    catalogo(aviso("a.uno", { efectos: { popupMs: "3s" } })),
    catalogo(aviso("a.uno", { efectos: [] })),
  ]
  for (const roto of rotos) assert.notDeepEqual(validarCatalogo(roto), [], JSON.stringify(roto))
})
