import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { GLib, createState, ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let estado = "sin-driver"
sistema.responder = (argv) => {
  if (argv[0] === "sudo") { estado = argv.at(-1)!; return "" }
  return `${estado}\n`
}
simular({
  "gi://GLib": { default: { ...GLib, FileTest: { IS_EXECUTABLE: 2 } } },
  "ags": { createState }, "ags/process": { execAsync },
})
const t = await import("../../../../ags/servicios/dispositivos/teclasFn.ts")
const HELPER = "/usr/local/bin/gigishell-teclado-fn"

test("sin el driver no se ofrece ni se ejecuta el cambio", async () => {
  await t.refrescarTeclasFn()
  await t.alternarTeclasFn()
  assert.equal(t.teclasFnDisponible.get(), false)
  assert.equal(ejecutados.some((a) => a[0] === "sudo"), false)
})

test("alternar va y vuelve leyendo el estado real", async () => {
  estado = "multimedia"
  await t.refrescarTeclasFn()
  await t.alternarTeclasFn()
  assert.equal(t.teclasFnEstandar.get(), true)
  await t.alternarTeclasFn()
  assert.equal(t.teclasFnEstandar.get(), false)
  assert.equal(t.teclasFnOcupado.get(), false)
})

test("contrato con system/teclado: verbos autorizados en sudoers", () => {
  const sudoers = readFileSync(new URL("../../../../system/teclado/sudoers-gigishell-teclado-fn", import.meta.url), "utf8")
  for (const v of ["estandar", "multimedia"]) assert.match(sudoers, new RegExp(`${HELPER} ${v}\\b`), v)
})
