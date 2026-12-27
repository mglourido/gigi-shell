// Los textos visibles: cada clave que pide el código existe en su JSON y los {{nombre}} que lleva son
// los que el código rellena. Una clave que falta sale en pantalla como hueco (o rompe la sección) y
// un marcador sin rellenar, con las llaves puestas; ninguna de las dos cosas da error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

const AGS = resolve(import.meta.dirname, "../../../ags")
const NOMBRE = "[\\p{L}_$][\\p{L}\\p{N}_$]*"

function fuentes(dir = AGS): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith("@") || e.name === "node_modules") return []
    const ruta = join(dir, e.name)
    return e.isDirectory() ? fuentes(ruta) : /\.tsx?$/.test(e.name) ? [ruta] : []
  })
}
/** Sin comentarios, respetando las cadenas (una URL lleva `//`). */
const sinComentarios = (s: string) => s.replace(
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
  (_, cadena) => cadena ?? " ")

interface Cadena { inicio: number; fin: number; ruta: string; valor: unknown; falta: boolean }

/** Cada `textos.a.b` (o alias suyo, `const t = textos.a`) del fichero, resuelto contra su JSON. */
function cadenas(fichero: string, codigo: string): Cadena[] {
  const raices: { nombre: string; desde: number; ruta: string; valor: any }[] = []
  for (const m of codigo.matchAll(/import (\w+) from "((?:\.\.?\/)+textos\/[^"]+\.json)"/g)) {
    const json = resolve(dirname(fichero), m[2])
    raices.push({ nombre: m[1], desde: 0, ruta: relative(join(AGS, "textos"), json), valor: JSON.parse(readFileSync(json, "utf8")) })
  }
  const salida: Cadena[] = []
  const vistos = new Set<string>()
  // Los alias se descubren sobre la marcha: `raices` crece mientras se recorre.
  for (let i = 0; i < raices.length; i++) {
    const raiz = raices[i]
    if (vistos.has(raiz.nombre)) continue
    vistos.add(raiz.nombre)
    const uso = new RegExp(`(?<![\\p{L}\\p{N}_$."'/])${raiz.nombre}((?:\\??\\.${NOMBRE}|\\["[^"\\]]+"\\])+)`, "gu")
    for (const m of codigo.matchAll(uso)) {
      // El alias vigente es el último definido antes del uso (`t` se repite en cada función).
      const vigente = raices.filter((r) => r.nombre === raiz.nombre && r.desde <= m.index).at(-1)
      if (!vigente) continue
      let valor: any = vigente.valor, falta = false, ruta = vigente.ruta
      for (const [, punto, corchete] of m[1].matchAll(new RegExp(`\\??\\.(${NOMBRE})|\\["([^"\\]]+)"\\]`, "gu"))) {
        const clave = punto ?? corchete
        if (valor === null || typeof valor !== "object" || Array.isArray(valor)) break // método de la cadena o lista
        if (!Object.hasOwn(valor, clave)) { falta = !(clave in Object.prototype); break }
        valor = valor[clave]
        ruta += `.${clave}`
      }
      const fin = m.index + m[0].length
      salida.push({ inicio: m.index, fin, ruta: falta ? `${vigente.ruta}${m[1]}` : ruta, valor, falta })
      const alias = codigo.slice(0, m.index).match(/(?:const|let) (\w+) = $/)
      if (alias && !falta && typeof valor === "object" && !/^[([]/.test(codigo.slice(fin))) {
        raices.push({ nombre: alias[1], desde: fin, ruta, valor })
      }
    }
  }
  return salida
}

/** Argumentos de la llamada que abre en `desde` (justo tras el paréntesis), cortados por comas. */
function argumentos(codigo: string, desde: number): { inicio: number; texto: string }[] {
  const salida: { inicio: number; texto: string }[] = []
  let hondo = 0, inicio = desde, comilla = ""
  for (let i = desde; i < codigo.length; i++) {
    const c = codigo[i]
    if (comilla) { if (c === "\\") i++; else if (c === comilla) comilla = ""; continue }
    if (c === '"' || c === "'" || c === "`") comilla = c
    else if ("([{".includes(c)) hondo++
    else if (")]}".includes(c)) {
      if (hondo === 0) { salida.push({ inicio, texto: codigo.slice(inicio, i) }); return salida }
      hondo--
    } else if (c === "," && hondo === 0) {
      salida.push({ inicio, texto: codigo.slice(inicio, i) })
      inicio = i + 1
    }
  }
  return salida
}

const marcadores = (v: unknown) => typeof v === "string" ? [...v.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]) : []

const FICHEROS = fuentes().map((f) => {
  const codigo = sinComentarios(readFileSync(f, "utf8"))
  return { nombre: relative(AGS, f), codigo, cadenas: cadenas(f, codigo) }
})

test("cada texto que pide el código existe en su JSON", () => {
  assert.ok(FICHEROS.flatMap((f) => f.cadenas).length > 500, "no se han encontrado los usos de los textos")
  const faltan = FICHEROS.flatMap((f) => f.cadenas.filter((c) => c.falta).map((c) => `${f.nombre}: ${c.ruta}`))
  assert.deepEqual(faltan, [])
})

/** Las llamadas a formatearTexto del fichero: dónde está la plantilla, qué textos usa y qué claves da. */
function llamadas(f: (typeof FICHEROS)[number]) {
  return [...f.codigo.matchAll(/(?<!function )\bformatearTexto\(/g)].flatMap((m) => {
    const [plantilla, valores] = argumentos(f.codigo, m.index + m[0].length)
    if (!valores) return []
    const desde = plantilla.inicio, hasta = plantilla.inicio + plantilla.texto.length
    const usadas = f.cadenas.filter((c) => c.inicio >= desde && c.fin <= hasta && typeof c.valor === "string")
    const objeto = valores.texto.trim()
    const claves = objeto.startsWith("{") && !objeto.includes("...")
      ? argumentos(`${objeto.slice(1, -1)})`, 0).map((a) => a.texto.split(":")[0].trim()).filter(Boolean)
      : null
    return [{ desde, hasta, usadas, claves }]
  })
}

test("cada llamada a formatearTexto da los valores que pide su plantilla", () => {
  const mal: string[] = []
  let comprobadas = 0
  for (const f of FICHEROS) {
    for (const { usadas, claves } of llamadas(f)) {
      if (!usadas.length || !claves) continue
      comprobadas++
      for (const c of usadas) {
        const sobran = marcadores(c.valor).filter((x) => !claves.includes(x))
        if (sobran.length) mal.push(`${f.nombre}: ${c.ruta} deja sin rellenar ${sobran.join(", ")}`)
      }
      const pedidas = new Set(usadas.flatMap((c) => marcadores(c.valor)))
      const nadie = claves.filter((x) => !pedidas.has(x))
      if (nadie.length) mal.push(`${f.nombre}: ${usadas[0].ruta} no tiene ${nadie.map((x) => `{{${x}}}`).join(", ")}`)
    }
  }
  assert.ok(comprobadas > 30, `solo se han entendido ${comprobadas} llamadas`)
  assert.deepEqual(mal, [])
})

test("ninguna plantilla con {{…}} se pinta sin que alguien la rellene", () => {
  const sueltas: string[] = []
  for (const f of FICHEROS) {
    const todas = llamadas(f)
    // Una plantilla guardada en una variable la rellena una llamada del mismo fichero con esa variable.
    const porVariable = todas.filter((l) => !l.usadas.length && l.claves)
    for (const c of f.cadenas) {
      const pide = marcadores(c.valor)
      if (!pide.length || /^\s*\.replace/.test(f.codigo.slice(c.fin))) continue
      if (todas.some((l) => c.inicio >= l.desde && c.fin <= l.hasta)) continue
      if (!porVariable.some((l) => pide.every((x) => l.claves!.includes(x)))) sueltas.push(`${f.nombre}: ${c.ruta}`)
    }
  }
  assert.deepEqual(sueltas, [])
})
