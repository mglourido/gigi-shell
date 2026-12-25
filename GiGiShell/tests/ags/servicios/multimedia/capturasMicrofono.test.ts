// Quién usa el micrófono, a partir de `pactl -f json list source-outputs`.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  clasificarCapturas, FUENTE_INVALIDA, hayUsoDeMicrofono,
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
