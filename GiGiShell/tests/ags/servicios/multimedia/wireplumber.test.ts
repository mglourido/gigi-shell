// WirePlumber puede tardar en estar disponible: cada consumidor recibe null o el singleton de sesión.
import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { simular } from "../energia/_falsos.ts"

let obtenerDefault: () => any = () => instancia
let lecturas = 0
const instancia = { audio: { nombre: "audio" } }
simular({
  "gi://AstalWp": { default: { get_default: () => { lecturas++; return obtenerDefault() } } },
})

let numero = 0
const cargar = () => import(`../../../../ags/servicios/multimedia/wireplumber.ts?caso=${++numero}`)

beforeEach(() => {
  obtenerDefault = () => instancia
  lecturas = 0
})

test("reutiliza una instancia y expone su audio sin volver a consultar Astal", async () => {
  const modulo = await cargar()
  assert.equal(modulo.obtenerWirePlumber(), instancia)
  assert.equal(modulo.obtenerAudioWirePlumber(), instancia.audio)
  assert.equal(modulo.obtenerWirePlumber(), instancia)
  assert.equal(lecturas, 1)
})

test("una sesión sin WirePlumber devuelve null", async () => {
  obtenerDefault = () => null
  const modulo = await cargar()
  assert.equal(modulo.obtenerWirePlumber(), null)
  assert.equal(modulo.obtenerAudioWirePlumber(), null)
})

test("un fallo de arranque devuelve null y permite recuperarse en la siguiente consulta", async () => {
  let falla = true
  obtenerDefault = () => {
    if (falla) throw new Error("servicio de audio aún no inició")
    return instancia
  }
  const modulo = await cargar()
  assert.equal(modulo.obtenerWirePlumber(), null)
  falla = false
  assert.equal(modulo.obtenerWirePlumber(), instancia)
  assert.equal(lecturas, 2)
})

test("un objeto cuyo audio falla al leerse tampoco rompe al consumidor", async () => {
  obtenerDefault = () => Object.defineProperty({}, "audio", { get: () => { throw new Error("audio no listo") } })
  const modulo = await cargar()
  assert.equal(modulo.obtenerAudioWirePlumber(), null)
})
