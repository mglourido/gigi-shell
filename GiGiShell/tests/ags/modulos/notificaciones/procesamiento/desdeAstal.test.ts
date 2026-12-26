// Traducción de la notificación de AstalNotifd: si cambia la forma de sus hints o campos tras una
// actualización, aquí se ve.
import { test } from "node:test"
import assert from "node:assert/strict"
import { desdeAstal } from "../../../../../ags/modulos/notificaciones/procesamiento/desdeAstal.ts"

const variante = (valor: unknown, tipo = typeof valor === "string" ? "s" : "i") =>
  ({ get_type_string: () => tipo, get_string: () => [valor], deep_unpack: () => valor })

test("copia los campos y sanea acciones, ausentes y reemplazos", () => {
  const e = desdeAstal({ id: 3, app_name: "A", summary: "S", urgency: 2, expire_timeout: 500, image_path: "/i",
    actions: [{ id: "ok", label: "Vale" }, { id: "sin" }, { label: "sin id" }] } as any, false)
  assert.deepEqual([e.id, e.idNuevo, e.appName, e.body, e.appIcon, e.urgency, e.expireTimeout, e.image, e.diferida],
    [3, true, "A", "", "", 2, 500, "/i", false])
  assert.deepEqual(e.actions, [{ id: "ok", label: "Vale" }, { id: "sin", label: "sin" }])
  const vacia = desdeAstal({ id: 1 } as any, true)
  assert.deepEqual([vacia.idNuevo, vacia.urgency, vacia.actions, vacia.expireTimeout, vacia.image],
    [false, 1, [], undefined, undefined])
})

test("los hints se leen una vez y solo si se piden", () => {
  let lecturas = 0
  const valores: Record<string, unknown> = { texto: "x", numero: 7, si: 1, texto_si: "true", no: 0, vacio: "" }
  const e = desdeAstal({ id: 1, get hints() {
    lecturas++
    return {
      lookup_value: (k: string) => (k in valores ? variante(valores[k]) : null),
      recursiveUnpack: () => ({ a: "t", b: 2, c: true, d: { anidado: 1 } }),
    }
  } } as any, false)
  assert.equal(lecturas, 0)
  assert.deepEqual([e.hint("texto"), e.hint("numero"), e.hint("vacio"), e.hint("nada")], ["x", "7", undefined, undefined])
  assert.deepEqual(["si", "texto_si", "no", "nada"].map((k) => e.hintBool(k)), [true, true, false, false])
  assert.deepEqual(e.hintsTexto(), { a: "t", b: "2", c: "true" })
  assert.equal(lecturas, 1)
})

test("unos hints que fallan no rompen la ingesta", () => {
  const e = desdeAstal({ id: 1, get hints(): never { throw new Error("libastal") } } as any, false)
  assert.deepEqual([e.hint("a"), e.hintBool("a"), e.hintsTexto()], [undefined, false, {}])
})
