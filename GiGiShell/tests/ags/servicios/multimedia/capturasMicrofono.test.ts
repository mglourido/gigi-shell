// Quién usa el micrófono, a partir de `pactl -f json list source-outputs`.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  capturasSinClasificar, claveCaptura, clasificarCapturas, completarOrigenes, detalleCaptura,
  esUsoDeMicrofono, FUENTE_INVALIDA, hayUsoDeMicrofono, ignoradaSiempre, mismosOrigenes,
} from "../../../../ags/servicios/multimedia/capturasMicrofono.ts"

const captura = (serial: number, description: string | null, name: string | null = null) =>
  ({ serial, description, name })

test("micrófono, monitor de un altavoz y salida de otra app", () => {
  const origenes = clasificarCapturas(JSON.stringify([
    { index: 1, source: 60, properties: {} },
    { index: 2, source: 59, properties: { "stream.capture.sink": "true" } },
    { index: 3, source: FUENTE_INVALIDA },
    { source: 60 },
  ]))
  assert.deepEqual([...origenes], [[1, "microfono"], [2, "sistema"], [3, "sistema"]])
})

test("una salida que no es una lista no clasifica nada, y una ilegible lanza", () => {
  assert.equal(clasificarCapturas('{"error": 1}').size, 0)
  assert.throws(() => clasificarCapturas("Connection failure"))
})

test("lo desconocido cuenta, salvo mientras se consulta", () => {
  const lista = [captura(9, "nueva")]
  assert.equal(hayUsoDeMicrofono(lista, [], new Map()), true)
  assert.equal(hayUsoDeMicrofono(lista, [], new Map(), "espera"), false)
  assert.equal(hayUsoDeMicrofono(null, [], new Map()), false)
})

test("cava nunca cuenta; lo que aparta el usuario tampoco; sin identidad no se aparta", () => {
  const micro = new Map([[1, "microfono" as const]])
  assert.equal(hayUsoDeMicrofono([captura(1, "cava")], [], micro), false)
  assert.equal(hayUsoDeMicrofono([captura(1, null, "discord")], ["discord"], micro), false)
  assert.equal(hayUsoDeMicrofono([captura(1, null, null)], [""], micro), true)
})

test("la identidad es el node.name; el media.name solo se enseña si añade algo", () => {
  assert.equal(claveCaptura(captura(1, " WEBRTC VoiceEngine ", "recStream")), "WEBRTC VoiceEngine")
  assert.equal(claveCaptura(captura(1, null, "media")), "media")
  assert.equal(claveCaptura(captura(1, null, null)), "")
  assert.equal(detalleCaptura(captura(1, "app", "game capture")), "game capture")
  assert.equal(detalleCaptura(captura(1, "app", "app")), "")
  assert.equal(detalleCaptura(captura(1, "app")), "")
  assert.deepEqual([ignoradaSiempre(captura(1, "cava")), ignoradaSiempre(captura(1, "Cava"))], [true, false])
  assert.equal(esUsoDeMicrofono(captura(5, "x"), [], new Map([[5, "sistema" as const]])), false)
})

test("se pregunta una sola vez: lo que no contesta queda como micrófono", () => {
  const recorders = [captura(1, "cava"), captura(2, "a"), captura(3, "b")]
  const conocidos = new Map([[2, "sistema" as const]])
  assert.deepEqual(capturasSinClasificar(recorders, conocidos).map((c) => c.serial), [3])
  assert.deepEqual(capturasSinClasificar(null, conocidos), [])
  const completos = completarOrigenes(conocidos, [2, 3])
  assert.deepEqual([...completos], [[2, "sistema"], [3, "microfono"]])
  assert.equal(conocidos.size, 1, "no modifica el mapa publicado")
  assert.equal(mismosOrigenes(completos, new Map(completos)), true)
  assert.equal(mismosOrigenes(completos, conocidos), false)
  assert.equal(mismosOrigenes(conocidos, new Map([[2, "microfono" as const]])), false)
})
