import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

let leer: () => string = () => ""
simular({ "gi://GLib": { default: { file_get_contents: () => [true, new TextEncoder().encode(leer())] } } })
const { prioridadNormal } = await import("../../../ags/utilidades/prioridadNormal.ts")

/** /proc/self/stat con un nombre de proceso con espacios y paréntesis; `nice` es el campo 19. */
const stat = (nice: number) => `42 (a) b) S ${Array(14).fill("7").join(" ")} 20 ${nice} 9 0 123`
const con = (nice: number) => { leer = () => stat(nice); return prioridadNormal(["app", "a b"]) }

test("con el panel priorizado, lo que lanza vuelve a nice 0", () => {
  assert.deepEqual(con(-6), ["nice", "-n", "6", "app", "a b"])
})

test("sin prioridad, o si no se puede leer, la orden no cambia", () => {
  for (const nice of [0, 10]) assert.deepEqual(con(nice), ["app", "a b"])
  for (const roto of [() => "", () => { throw new Error("sin /proc") }]) {
    leer = roto
    assert.deepEqual(prioridadNormal(["app"]), ["app"])
  }
})
