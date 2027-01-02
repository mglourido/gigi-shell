import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../energia/_falsos.ts"

let existe = false
let falloGuardar = false
const guardados: unknown[][] = []
simular({
  "gi://GLib": { default: { ...GLib, file_test: () => existe, unlink: () => { existe = false } } },
  "../almacenamiento/rutas.ts": { rutaConfig: (nombre: string) => `/falso/config/gigishell/${nombre}` },
  "../almacenamiento/json": {
    saveJsonAsync: (ruta: string, datos: unknown, etiqueta: string, modo: number, final: (ok: boolean) => void) => {
      guardados.push([ruta, datos, etiqueta, modo])
      existe = !falloGuardar
      final(!falloGuardar)
    },
  },
})

const credenciales = await import("../../../../ags/servicios/seguridad/virustotalCredenciales.ts")

test("usa el archivo compatible con eventd y permisos privados", async () => {
  existe = false
  falloGuardar = false
  assert.equal(credenciales.hayClave(), false)
  assert.equal(await credenciales.guardarCredencial("Abc123"), true)
  assert.deepEqual(guardados, [[
    "/falso/config/gigishell/virustotal-creds.json", { api_key: "Abc123" }, "virustotal-creds", 0o600,
  ]])
  assert.equal(credenciales.hayClave(), true)
})

test("reporta errores de escritura y borra la credencial existente", async () => {
  falloGuardar = true
  assert.equal(await credenciales.guardarCredencial("Abc123"), false)
  existe = true
  credenciales.quitarCredencial()
  assert.equal(credenciales.hayClave(), false)
})
