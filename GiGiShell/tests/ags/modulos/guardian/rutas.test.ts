import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../../servicios/energia/_falsos.ts"

simular({ "gi://GLib": { default: GLib } })
const r = await import("../../../../ags/modulos/guardian/rutas.ts")

test("lo que se enseña al preguntar no confunde una carpeta vecina con el HOME", () => {
  assert.equal(r.carpetaCorta("/falso/casa/x"), "~")
  assert.equal(r.carpetaCorta("/falso/casa/docs/x"), "~/docs")
  assert.equal(r.carpetaCorta("/falso/casa-ajena/x"), "/falso/casa-ajena")
  assert.equal(r.carpetaCorta("/x"), "/")
  assert.equal(r.nombreArchivo("/a/b.txt"), "b.txt")
})
