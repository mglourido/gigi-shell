// acento.json: lo que se arrastra con un deslizador se ve al instante y se escribe una sola vez.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../energia/_falsos.ts"

const guardados: [string, any][] = []
let disco: unknown = { version: 1, parametros: { satMin: 0.33 }, manuales: ["#ABCDEF"] }
simular({
  "gi://GLib": { default: GLib },
  ags: { createState },
  "../almacenamiento/json": {
    cargarJsonCrudo: () => disco,
    saveJsonAsync: (r: string, v: unknown) => guardados.push([r, v]),
  },
})
const m = await import("../../../../ags/servicios/fondos/acentoPreferencias.ts")
const reglas = await import("../../../../ags/servicios/fondos/acentoAjustes.ts")
const inicial = m.ajustesAcento.get()
beforeEach(() => { vencer(); guardados.length = 0 })

test("carga lo guardado sobre los valores de fábrica", () => {
  assert.deepEqual(inicial, reglas.leerAjustes(disco))
  assert.notDeepEqual(inicial, reglas.ajustesFabrica())
})

test("muchos cambios seguidos, una escritura con el estado final", () => {
  m.setAcentoManual(1, "#112233")
  m.setParametroAcento("satMin", 0.4)
  m.setParametroAcento("satMin", 0.5)
  assert.equal(guardados.length, 0)
  assert.equal(relojes.size, 1)
  vencer()
  assert.equal(guardados.length, 1)
  assert.equal(guardados[0][0], "/falso/config/gigishell/acento.json")
  assert.deepEqual(guardados[0][1], reglas.serializarAjustes(m.ajustesAcento.get()))
  assert.equal(m.ajustesAcento.get().manuales[1], "#112233")
})

test("repetir el mismo valor no escribe", () => {
  m.setParametroAcento("satMin", 0.5)
  m.setAcentoManual(1, "#112233")
  assert.equal(relojes.size, 0)
})

test("quitar un color manual y restablecer", () => {
  m.setAcentoManual(1, null)
  assert.equal(m.ajustesAcento.get().manuales[1], null)
  m.restablecerAjustesAcento()
  assert.deepEqual(m.ajustesAcento.get(), reglas.ajustesFabrica())
})
