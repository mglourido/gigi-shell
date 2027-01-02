// La fuente de recorders no debe romper la UI si WirePlumber aún no ha enumerado el audio.
import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { simular } from "../energia/_falsos.ts"

let audio: any = null
const sincronizadas: unknown[] = []
const enlaces: Array<{ objeto: unknown; propiedad: string; mapa: (valor: any) => unknown }> = []
simular({
  ags: {
    createBinding: (objeto: any, propiedad: string) => (mapa: (valor: any) => unknown) => {
      enlaces.push({ objeto, propiedad, mapa })
      return { leer: () => mapa(objeto[propiedad]) }
    },
  },
  "./wireplumber": { obtenerAudioWirePlumber: () => audio },
  "./origenCapturas": { sincronizarOrigenes: (capturas: unknown) => sincronizadas.push(capturas) },
})

const modulo = await import("../../../../ags/servicios/multimedia/fuenteCapturasWp.ts")

beforeEach(() => {
  audio = null
  sincronizadas.length = 0
  enlaces.length = 0
})

test("sin audio devuelve null sin crear un binding", () => {
  assert.equal(modulo.observarCapturasWp(), null)
  assert.deepEqual([sincronizadas, enlaces], [[], []])
})

test("clasifica los recorders iniciales y convierte una lista ausente en vacía", () => {
  audio = { recorders: undefined }
  const binding = modulo.observarCapturasWp() as { leer: () => unknown }
  assert.deepEqual(sincronizadas, [[]])
  assert.equal(enlaces[0].objeto, audio)
  assert.equal(enlaces[0].propiedad, "recorders")
  assert.deepEqual(binding.leer(), [])
})

test("el binding conserva los recorders nuevos y un getter fallido se degrada a null", () => {
  const recorders = [{ serial: 3, name: "mic" }]
  audio = { recorders }
  const binding = modulo.observarCapturasWp() as { leer: () => unknown }
  assert.equal(binding.leer(), recorders)

  audio = Object.defineProperty({}, "recorders", { get: () => { throw new Error("WirePlumber a medio iniciar") } })
  assert.equal(modulo.observarCapturasWp(), null)
})
