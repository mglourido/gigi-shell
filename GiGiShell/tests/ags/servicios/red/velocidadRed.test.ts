import { test } from "node:test"
import assert from "node:assert/strict"
import { bytesPorSegundo, formatearVelocidad, sumarBytesInterfaces } from "../../../../ags/servicios/red/velocidadRed.ts"

// Forma de /proc/net/dev: rx es la 1ª columna y tx la 9ª; el nombre puede ir pegado al número.
const DEV = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 999 9 0 0 0 0 0 0 999 9 0 0 0 0 0 0
  wlo1: 100 1 0 0 0 0 0 0 10 1 0 0 0 0 0 0
enp0s1:12345678 1 0 0 0 0 0 0 20 1 0 0 0 0 0 0
`

test("suma todo menos el loopback exacto: wlo1 cuenta", () => {
  assert.deepEqual(sumarBytesInterfaces(DEV), { bajada: 12345778, subida: 30 })
  assert.deepEqual(sumarBytesInterfaces(""), { bajada: 0, subida: 0 })
  assert.deepEqual(sumarBytesInterfaces("eth0: basura"), { bajada: 0, subida: 0 })
})

test("una interfaz que desaparece no da velocidad negativa ni se divide por cero", () => {
  assert.equal(bytesPorSegundo(100, 50, 1), 0)
  assert.equal(bytesPorSegundo(0, 10, 0), 0)
  assert.equal(bytesPorSegundo(0, 10, 2), 5)
  assert.deepEqual([512, 2048, 3 * 1024 ** 2].map(formatearVelocidad), ["512B/s", "2.0K", "3.0M"])
})
