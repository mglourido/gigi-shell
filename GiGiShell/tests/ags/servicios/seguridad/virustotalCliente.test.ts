import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

let salida = "200"
let falla = false
const peticiones: unknown[][] = []
simular({
  "../../utilidades/curlSecreto.ts": {
    curlSecreto: async (...args: unknown[]) => {
      peticiones.push(args)
      if (falla) throw new Error("sin red")
      return salida
    },
  },
})

const cliente = await import("../../../../ags/servicios/seguridad/virustotalCliente.ts")

test("consulta solo por HTTPS y manda la clave en cabecera separada de argv", async () => {
  assert.equal(await cliente.probarClave("Abc123"), 200)
  const [args, datos, cabeceras] = peticiones[0] as [string[], string[], string[]]
  assert.ok(args.includes("--proto"))
  assert.ok(args.includes("=https"))
  assert.ok(args.some((arg) => arg.startsWith("https://www.virustotal.com/api/v3/files/")))
  assert.deepEqual(datos, [])
  assert.deepEqual(cabeceras, ["x-apikey: Abc123"])
  assert.equal(args.join(" ").includes("Abc123"), false)
})

test("conserva códigos HTTP útiles y traduce un fallo de transporte a cero", async () => {
  salida = "429"
  assert.equal(await cliente.probarClave("Abc123"), 429)
  falla = true
  assert.equal(await cliente.probarClave("Abc123"), 0)
})
