import { test } from "node:test"
import assert from "node:assert/strict"
import { actualizarColorBanda, COLORES_ONDA_RGB } from "../../../../../../ags/modulos/barra/multimedia/spotify/coloresOnda.ts"

test("cambia de color en cada golpe: al volver a subir tras haber bajado", () => {
  const banda = { color: 0, bajando: false }
  actualizarColorBanda(banda, 1, 2)
  assert.equal(banda.color, 0)
  actualizarColorBanda(banda, 2, 1); actualizarColorBanda(banda, 1, 1)
  assert.deepEqual(banda, { color: 0, bajando: true })
  actualizarColorBanda(banda, 1, 3)
  assert.deepEqual(banda, { color: 1, bajando: false })
  banda.color = COLORES_ONDA_RGB.length - 1; banda.bajando = true
  actualizarColorBanda(banda, 0, 1)
  assert.equal(banda.color, 0)
})
