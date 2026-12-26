import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  ID_DIFERIDA_MAX, ID_DIFERIDA_MIN, leerPendientes, liberarId, primerIdDiferido,
} from "../../../../../ags/modulos/notificaciones/procesamiento/pendientes.ts"
import {
  accionesConUbicacion, rutaArchivoDeHint,
} from "../../../../../ags/modulos/notificaciones/procesamiento/ubicacionArchivo.ts"

const leer = (notificaciones: unknown[]) => leerPendientes({ version: 1, notificaciones }, ID_DIFERIDA_MIN, 1000)

test("un fichero roto no da nada, y una entrada rota no se lleva las demás", () => {
  for (const roto of [null, [], "x", {}, { notificaciones: 3 }]) assert.deepEqual(leerPendientes(roto, ID_DIFERIDA_MIN, 1000), [])
  const [a, b, ...resto] = leer([
    null, 4, [], {},
    { app: "Editor", hora: 900, urgencia: 9, hints: { "image-path": "/inventada.png", "suppress-sound": "true", raro: 5 } },
    { titulo: "futura", hora: 5000 },
  ])
  assert.equal(resto.length, 0)
  assert.deepEqual([a.urgency, a.timestamp, a.image, a.diferida], [1, 900, "/inventada.png", true])
  assert.deepEqual([a.hintBool("suppress-sound"), a.hint("raro"), b.timestamp], [true, undefined, 1000])
})

test("salen en orden de llegada con ids de un rango que AstalNotifd no usa", () => {
  const salida = leer([{ titulo: "segunda", hora: 800 }, { titulo: "primera", hora: 700 }])
  assert.deepEqual(salida.map((n) => n.summary), ["primera", "segunda"])
  assert.deepEqual(salida.map((n) => n.id).sort(), [ID_DIFERIDA_MIN, ID_DIFERIDA_MIN + 1])
  assert.equal(primerIdDiferido([1, ID_DIFERIDA_MIN + 7]), ID_DIFERIDA_MIN + 8)
  assert.equal(primerIdDiferido([ID_DIFERIDA_MAX - 1]), ID_DIFERIDA_MIN)
})

test("liberar un id renumera solo la que lo ocupaba", () => {
  const lista = [{ id: 1 }, { id: 2 }]
  assert.equal(liberarId(lista, 3), lista)
  assert.deepEqual(liberarId(lista, 2), [{ id: 1 }, { id: ID_DIFERIDA_MIN }])
})

// Contrato entre binario y shell: un campo renombrado en Rust llegaría vacío sin ningún error.
test("cada campo que escribe notif-respaldo llega a la notificación", () => {
  const rust = readFileSync(new URL("../../../../../notif-respaldo/src/pendientes.rs", import.meta.url), "utf8")
  const bloque = rust.slice(rust.indexOf("json!({"), rust.indexOf("})", rust.indexOf("json!({")))
  const campos = [...bloque.matchAll(/"(\w+)":/g)].map((m) => m[1])
  const muestra: Record<string, unknown> = {
    id: 7, app: "A", icono: "I", titulo: "T", cuerpo: "C", urgencia: 2, hora: 500, expira: 30, hints: { k: "v" },
  }
  assert.deepEqual(campos.sort(), Object.keys(muestra).sort())
  const [n] = leer([muestra])
  assert.deepEqual(
    [n.appName, n.appIcon, n.summary, n.body, n.urgency, n.timestamp, n.expireTimeout, n.hint("k")],
    ["A", "I", "T", "C", 2, 500, 30, "v"],
  )
})

test("«Abrir ubicación» solo con ruta absoluta, al final y una vez", () => {
  assert.equal(rutaArchivoDeHint("captura.png"), undefined)
  assert.equal(rutaArchivoDeHint(" /tmp/inventada.png "), "/tmp/inventada.png")
  const acciones = accionesConUbicacion([{ id: "a", label: "A" }], "/tmp/x")
  assert.equal(acciones.length, 2)
  assert.equal(accionesConUbicacion(acciones, "/tmp/x"), acciones)
})

test("al agotar el rango los ids vuelven al principio", () => {
  const dos = { notificaciones: [{ titulo: "a", hora: 1 }, { titulo: "b", hora: 2 }] }
  assert.deepEqual(leerPendientes(dos, ID_DIFERIDA_MAX - 1, 10).map((n) => n.id), [ID_DIFERIDA_MAX - 1, ID_DIFERIDA_MIN])
})
