// Qué salidas y entradas se ven en Quick Settings y con qué nombre.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  claveEndpoint, DISPONIBLE_DESCONOCIDA, DISPONIBLE_NO, DISPONIBLE_SI, esEndpointMuerto,
  esSalidaDigital, etiquetaEndpoint, repartirEndpoints,
} from "../../../../ags/servicios/multimedia/endpointsAudio.ts"

const info = (id: number, nodeName: string, ruta: number | null = DISPONIBLE_DESCONOCIDA, rutas: number[] = []) =>
  ({ id, nodeName, disponibilidadRuta: ruta, disponibilidadRutas: rutas })

test("solo está muerto lo que el hardware afirma que no tiene nada enchufado", () => {
  assert.equal(esEndpointMuerto(info(1, "a", DISPONIBLE_NO)), true)
  assert.equal(esEndpointMuerto(info(1, "a", DISPONIBLE_DESCONOCIDA)), false)
  assert.equal(esEndpointMuerto(info(1, "a", null, [DISPONIBLE_NO, DISPONIBLE_NO])), true)
  assert.equal(esEndpointMuerto(info(1, "a", null, [DISPONIBLE_NO, DISPONIBLE_SI])), false)
  assert.equal(esEndpointMuerto(info(1, "a", null, [])), false)
})

test("el activo siempre se ve, lo muerto nunca y el resto según lo apartado", () => {
  const lista = [info(1, "hdmi"), info(2, "usb"), info(3, "placa", DISPONIBLE_NO), info(4, "spdif")]
  const r = repartirEndpoints(lista, (x) => x, {
    kind: "spk", ocultos: ["spk:hdmi", "spk:usb", "mic:spdif"], idActivo: 2,
  })
  assert.deepEqual(r.visibles, [lista[1], lista[3]])
  assert.deepEqual(r.ocultos, [lista[0]])
  assert.equal(r.visibles[0], lista[1], "misma referencia: <For> indexa por identidad")
})

test("clave persistente por node.name, con el id solo como último recurso", () => {
  assert.equal(claveEndpoint("mic", info(7, "entrada")), "mic:entrada")
  assert.equal(claveEndpoint("spk", info(7, "")), "spk:id:7")
})

test("las salidas de pantalla y ópticas se reconocen", () => {
  for (const n of ["alsa_output.pci-x.hdmi-stereo", "x.iec958-stereo", "DisplayPort", "y.spdif"]) {
    assert.equal(esSalidaDigital(n), true, n)
  }
  assert.equal(esSalidaDigital("alsa_output.usb-x.analog-stereo"), false)
})

test("etiqueta: aparato arriba y perfil abajo, aunque falten campos", () => {
  assert.deepEqual(etiquetaEndpoint({ nick: "Cascos", perfil: "Estéreo" }), { titulo: "Cascos", subtitulo: "Estéreo" })
  assert.deepEqual(etiquetaEndpoint({ descripcion: "Placa Estéreo", perfil: "Estéreo" }),
    { titulo: "Placa", subtitulo: "Estéreo" })
  assert.deepEqual(etiquetaEndpoint({ descripcion: "Mono", perfil: "Mono", nombre: "node.x" }),
    { titulo: "node.x", subtitulo: "Mono" })
  assert.deepEqual(etiquetaEndpoint({}), { titulo: "Desconocido", subtitulo: "" })
})
