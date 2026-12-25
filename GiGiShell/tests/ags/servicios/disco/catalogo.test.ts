import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  ACCIONES, ACCIONES_AUTOMATIZABLES, CATEGORIAS, accion, agrupar, analisisCaducado, estimarLiberable,
} from "../../../../ags/servicios/disco/catalogo.ts"

const fuente = (ruta: string) => readFileSync(new URL(`../../../../${ruta}`, import.meta.url), "utf8")

test("nada que pida contraseña o se pague en la siguiente partida entra en el lote desatendido", () => {
  for (const id of ACCIONES_AUTOMATIZABLES) assert.notEqual(accion(id)?.privilegio, "pkexec", id)
  assert.equal(ACCIONES_AUTOMATIZABLES.includes("cachePaquetesTotal"), false)
  assert.equal(ACCIONES_AUTOMATIZABLES.includes("cacheSombreadores"), false)
})

// El binario Rust y el catálogo se entienden solo por estas cadenas y este número.
test("contrato con almacenamiento/: mismas acciones, categorías conocidas y versión de caché", () => {
  const acciones = fuente("almacenamiento/src/plan.rs").match(/pub const ACCIONES[^=]*=\s*&\[([\s\S]*?)\]/)?.[1]
  assert.deepEqual([...(acciones ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]).sort(),
    ACCIONES.map((a) => a.id).sort())

  for (const c of CATEGORIAS) {
    assert.ok(!c.accion || accion(c.accion), `${c.id} apunta a una acción que no existe`)
  }

  assert.equal(fuente("almacenamiento/src/analizar.rs").match(/pub const VERSION: u64 = (\d+)/)?.[1],
    fuente("ags/servicios/disco/analisis.ts").match(/const VERSION_CACHE = (\d+)/)?.[1])
})

test("agrupar ordena por tamaño, deja lo no medido al final y descarta lo desconocido", () => {
  const g = agrupar([
    { id: "registros", bytes: null }, { id: "papelera", bytes: 10 }, { id: "cacheUsuario", bytes: 50 },
    { id: "categoriaDelFuturo", bytes: 999 } as never,
  ])
  const filas = [...g.sistema, ...g.personal]
  assert.deepEqual(filas.map((f) => f.categoria.id).sort(), ["cacheUsuario", "papelera", "registros"])
  for (const grupo of [g.sistema, g.personal]) {
    const bytes = grupo.map((f) => f.bytes ?? -1)
    assert.deepEqual(bytes, [...bytes].sort((a, b) => b - a))
  }
  assert.equal(filas.find((f) => f.categoria.id === "registros")?.liberable, null)
})

test("la estimación nunca inventa: lo no medido la marca incompleta y lo negativo no resta", () => {
  const medidas = [
    { id: "papelera", bytes: 100, liberable: 100 }, { id: "miniaturas", bytes: 5, liberable: -50 },
    { id: "registros", bytes: null, liberable: null },
  ] as never
  assert.deepEqual(estimarLiberable(medidas, ["papelera", "miniaturas", "flatpak"]), { bytes: 100, completa: true })
  assert.deepEqual(estimarLiberable(medidas, ["papelera", "registros"]), { bytes: 100, completa: false })
})

test("un análisis sin fecha o del futuro está caducado", () => {
  assert.equal(analisisCaducado(0, 1000), true)
  assert.equal(analisisCaducado(2000, 1000), true)
  assert.equal(analisisCaducado(900, 1000, 600), false)
  assert.equal(analisisCaducado(400, 1000, 600), true)
})
