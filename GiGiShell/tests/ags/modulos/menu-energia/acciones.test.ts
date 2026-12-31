// El catálogo visual conserva las claves de preferencias y sus guiones existen.
import { test } from "node:test"
import assert from "node:assert/strict"
import { accessSync, constants, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  accionesVisibles, IDS_ACCIONES_ENERGIA, normalizarAccionesOcultas,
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

test("los guiones del servicio de energía son ejecutables", () => {
  const codigo = readFileSync(repo("ags/servicios/energia/accionesSesion.ts"), "utf8")
  const scripts = [...new Set([...codigo.matchAll(/guion\("([\w.-]+\.sh)"/g)].map((m) => m[1]))]
  assert.deepEqual(scripts.sort(), ["accion-energia.sh", "bloquear.sh"])
  for (const script of scripts) assert.doesNotThrow(() => accessSync(repo(`hypr/scripts/${script}`), constants.X_OK))
})
