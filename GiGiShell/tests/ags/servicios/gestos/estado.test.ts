// Lo que publica el demonio de gestos en `gestos-estado.json` y cómo lo entiende la barra.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createComputed, simular } from "../energia/_falsos.ts"

let interpretar: (contenido: string) => any
let actual: unknown = null
simular({
  "gi://GLib": { default: { get_user_config_dir: () => "/falso/config" } },
  ags: { createComputed },
  "../sistema/fuenteArchivoJson.ts": {
    crearFuenteArchivoJson: (o: any) => { interpretar = o.interpretar; return { get: () => actual ?? o.vacio } },
  },
})
const g = await import("../../../../ags/servicios/gestos/estado.ts")
const python = (f: string) => readFileSync(new URL(`../../../../hypr/scripts/gestos/${f}`, import.meta.url), "utf8")
const leer = (datos: object) => interpretar(JSON.stringify(datos))

test("un fichero a medias no deja el indicador encendido", () => {
  for (const datos of [{ activo: true }, { activo: true, estado: "apagado" }, { activo: true, estado: "inventado" }, { activo: "true", estado: "armado" }]) {
    const r = leer({ ...datos, mano: true })
    assert.deepEqual([r.activo, r.estado, r.mano], [false, "apagado", false], JSON.stringify(datos))
  }
  assert.equal(interpretar("null").activo, false)
  const r = leer({ activo: true, estado: "armado", mano: true, desde: "x", camara: 3, nombre: "Cámara" })
  assert.deepEqual([r.activo, r.mano, r.desde, r.camara, r.nombre], [true, true, null, null, "Cámara"])
})

test("todos los estados y gestos que publica el demonio tienen nombre en la barra", () => {
  const bloque = /class Estado\(Enum\):[\s\S]*?\n\n/.exec(python("deteccion.py"))![0]
  const estados = [...bloque.matchAll(/= "([a-z]+)"/g)].map((m) => m[1])
  assert.ok(estados.length >= 6)
  for (const estado of estados) {
    const r = leer({ activo: true, estado })
    assert.equal(r.estado, estado)
    assert.doesNotMatch(g.descripcionGestos(r), /undefined/)
  }
  const fuentes = python("deteccion.py") + python("gestos.py")
  const nombres = new Set([...fuentes.matchAll(/ultimo_gesto = \(?\s*"([a-z-]+)"(?: if .+? else "([a-z-]+)")?/g)]
    .flatMap((m) => [m[1], m[2]]).filter(Boolean))
  for (const lado of ["derecha", "izquierda"]) nombres.add(`swipe-${lado}`)
  assert.ok(nombres.has("flotar") && nombres.has("espera-fin"))
  for (const ultimoGesto of nombres) {
    assert.match(g.descripcionGestos(leer({ activo: true, estado: "armado", ultimoGesto })), /último: /, ultimoGesto)
  }
})

test("apagado enseña el motivo del último fallo", () => {
  const r = leer({ activo: false, estado: "apagado", motivo: "cámara ocupada" })
  assert.equal(g.descripcionGestos(r), "cámara ocupada")
})

test("la barra monta el indicador, muestra el motivo y marca la pausa según lo publicado", () => {
  const ver = () => [g.gestosActivos.get(), g.gestosMotivo.get(), g.gestosEnEspera.get()]
  actual = leer({ activo: true, estado: "espera", motivo: "viejo" })
  assert.deepEqual(ver(), [true, null, true])
  actual = leer({ activo: false, estado: "apagado", motivo: "cámara ocupada" })
  assert.deepEqual(ver(), [false, "cámara ocupada", false])
  actual = null
  assert.deepEqual(ver(), [false, null, false])
})
