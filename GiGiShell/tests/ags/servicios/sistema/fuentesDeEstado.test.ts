// Ficheros por los que los scripts hablan con el shell: si la ruta cambia en un lado, el indicador
// se queda vacío sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../energia/_falsos.ts"

const fuentes: any[] = []
const fabrica = (o: unknown) => { fuentes.push(o); return o }
simular({
  "gi://GLib": { default: GLib },
  "../sistema/fuenteArchivoJson": { crearFuenteArchivoJson: fabrica },
  "./fuenteArchivoJson": { crearFuenteArchivoJson: fabrica },
})
const { datosCapturaPantalla } = await import("../../../../ags/servicios/pantalla/captura.ts")
const { datosActualizaciones } = await import("../../../../ags/servicios/sistema/actualizaciones.ts")

test("captura de pantalla y actualizaciones: fichero, vacío e intérprete", () => {
  const c = datosCapturaPantalla as any, a = datosActualizaciones as any
  assert.equal(c.ruta, "/falso/config/gigishell/screencast.json")
  assert.equal(a.ruta, "/falso/config/gigishell/updates.json")
  for (const f of [c, a]) assert.deepEqual(f.interpretar("{}"), f.vacio)
})
