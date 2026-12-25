import { test } from "node:test"
import assert from "node:assert/strict"
import { normalizarAjustes, firmaImagen, valorDe, acotar, DEFINICIONES_FONDO } from "../../../../ags/servicios/fondos/ajustesFondo.ts"

test("acotar y normalizar como ajustes_fondo.py", () => {
  assert.equal(acotar(DEFINICIONES_FONDO.imagen.gamma, 1.234), 1.25)
  assert.deepEqual(normalizarAjustes("imagen", { contraste: 12.4, tono: "x", saturacion: -300 }), { contraste: 12, saturacion: -100 })
  assert.equal(normalizarAjustes("video", { velocidad: 1 }), null)
  assert.equal(normalizarAjustes("video", null), null)
})

test("firma estable en el orden del JSON de fábrica", () => {
  assert.equal(firmaImagen({ desenfoque: 3, brillo: 10 }), "brillo=10,desenfoque=3")
  assert.equal(firmaImagen(null), "")
  assert.equal(valorDe("video", null, "velocidad"), 1)
})
