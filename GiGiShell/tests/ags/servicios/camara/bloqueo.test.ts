import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { GLib, createState, ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let instalado = true
let estado = "unblocked"
let sinPermiso = false
let gestosFallan = false
const gestos: boolean[] = []
sistema.responder = (argv) => {
  if (argv[0] === "sudo") {
    if (sinPermiso) throw new Error("sudo: a password is required")
    estado = argv.at(-1) === "block" ? "blocked" : "unblocked"
    return ""
  }
  return `${estado}\n`
}
simular({
  "gi://GLib": { default: { ...GLib, FileTest: { IS_EXECUTABLE: 2 }, file_test: () => instalado } },
  "ags": { createState }, "ags/process": { execAsync },
  "../gestos/control.ts": {
    fijarGestos: async (activo: boolean) => {
      gestos.push(activo)
      if (gestosFallan) throw new Error("gestos.sh no responde")
    },
  },
})
const b = await import("../../../../ags/servicios/camara/bloqueo.ts")
const HELPER = "/usr/local/bin/gigishell-camara"

test("bloquear va por sudo -n y deja el estado leído del sistema", async () => {
  assert.equal(await b.fijarBloqueo(true), true)
  assert.deepEqual(ejecutados, [["sudo", "-n", HELPER, "block"], [HELPER, "status"]])
  assert.equal(b.bloqueoOcupado.get(), false)
})

test("si la orden falla, el interruptor vuelve al estado real y no se queda ocupado", async () => {
  sinPermiso = true
  assert.equal(await b.fijarBloqueo(false), true)
  assert.equal(b.bloqueoOcupado.get(), false)
})

// La cámara ya abierta no se corta con el bloqueo: el modo gestos hay que apagarlo aparte.
test("bloquear apaga el modo gestos, aunque el bloqueo falle; desbloquear no lo toca", async () => {
  sinPermiso = false
  await b.fijarBloqueo(false)
  gestos.length = 0
  await b.fijarBloqueo(true)
  assert.deepEqual(gestos, [false])
  await b.fijarBloqueo(false)
  assert.deepEqual(gestos, [false], "desbloquear no enciende ni apaga nada")
  sinPermiso = true
  await b.fijarBloqueo(true)
  assert.deepEqual(gestos, [false, false])
  sinPermiso = false
})

test("que falle el apagado de gestos no impide bloquear", async () => {
  gestosFallan = true
  ejecutados.length = 0
  assert.equal(await b.fijarBloqueo(true), true)
  assert.deepEqual(ejecutados, [["sudo", "-n", HELPER, "block"], [HELPER, "status"]])
  assert.equal(b.bloqueoOcupado.get(), false)
  gestosFallan = false
})

test("sin helper no se ofrece ni se ejecuta nada", async () => {
  instalado = false
  ejecutados.length = 0
  await b.refrescarBloqueo()
  await b.fijarBloqueo(false)
  assert.equal(b.bloqueoDisponible.get(), false)
  assert.deepEqual(ejecutados, [])
})

test("contrato con system/camara: ruta, verbos y palabra de estado", () => {
  const sistemaDir = new URL("../../../../system/camara/", import.meta.url)
  const helper = readFileSync(new URL("gigishell-camara.sh", sistemaDir), "utf8")
  const sudoers = readFileSync(new URL("sudoers-gigishell-camara", sistemaDir), "utf8")
  for (const verbo of ["block", "unblock", "status"]) assert.match(helper, new RegExp(`^\\s*${verbo}\\)`, "m"), verbo)
  assert.match(helper, /echo "?blocked/)
  for (const verbo of ["block", "unblock"]) assert.match(sudoers, new RegExp(`${HELPER} ${verbo}\\b`), verbo)
})
