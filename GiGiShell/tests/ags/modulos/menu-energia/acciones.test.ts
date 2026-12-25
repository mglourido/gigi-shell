// Las acciones del menú de energía son cadenas: un script renombrado o un request que ya no
// existe dejan el botón sin efecto visible.
import { test } from "node:test"
import assert from "node:assert/strict"
import { accessSync, constants, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  ACCIONES_ENERGIA, accionesVisibles, IDS_ACCIONES_ENERGIA, normalizarAccionesOcultas,
} from "../../../../ags/modulos/menu-energia/acciones.ts"

const repo = (r: string) => fileURLToPath(new URL(`../../../../${r}`, import.meta.url))

test("preferencia rota o desconocida: no oculta nada", () => {
  for (const v of [null, undefined, "lock", { lock: true }, [1, "nope"]]) {
    assert.deepEqual(normalizarAccionesOcultas(v), [])
  }
  assert.deepEqual(normalizarAccionesOcultas(["shutdown", "shutdown", "nope"]), ["shutdown"])
})

test("nunca deja el menú vacío", () => {
  const todas = [...IDS_ACCIONES_ENERGIA].reverse()
  assert.deepEqual(accionesVisibles(todas).map((a) => a.claseCss), [IDS_ACCIONES_ENERGIA[0]])
})

test("cada script y request que invocan los botones existe", () => {
  const puentes = readFileSync(repo("ags/puentes.ts"), "utf8")
  const comandos = ACCIONES_ENERGIA.map((a) => a.comando).join("\n")
  const scripts = [...comandos.matchAll(/~\/\.config\/hypr\/([\w./-]+\.sh)/g)].map((m) => m[1])
  assert.ok(scripts.length >= 4)
  for (const s of scripts) assert.doesNotThrow(() => accessSync(repo(`hypr/${s}`), constants.X_OK), s)
  const requests = [...comandos.matchAll(/(?:ags request|pedir-ags\.sh) ([\w-]+)/g)].map((m) => m[1])
  assert.deepEqual(requests.sort(), ["suspend", "toggle-suspension-falsa"])
  for (const r of requests) assert.ok(puentes.includes(`["${r}",`), r)
})

test("`~` solo se expande dentro de `sh -c`: execAsync no es una shell", () => {
  for (const a of ACCIONES_ENERGIA) if (a.comando.includes("~")) assert.match(a.comando, /^sh -c '.*'$/, a.claseCss)
})
