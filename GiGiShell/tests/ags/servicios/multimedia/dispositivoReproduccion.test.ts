import { test } from "node:test"
import assert from "node:assert/strict"
import {
  resolverDispositivo, casaConSalidaLocal, NOMBRE_ESTE_PC, GLIFOS_DISPOSITIVO,
} from "../../../../ags/servicios/multimedia/dispositivoReproduccion.ts"
import { parsearDispositivoConnect } from "../../../../ags/servicios/spotify/dispositivoConnect.ts"

const base = { salidasLocales: ["SIMGOT EW300 DSP", "SIMGOT EW300 DSP Estéreo analógico"], hostname: "arch-pc" }

test("un MPRIS que no es Spotify suena en este PC", () => {
  const d = resolverDispositivo({ ...base, esSpotify: false, connect: undefined })
  assert.equal(d?.nombre, NOMBRE_ESTE_PC)
  assert.equal(d?.local, true)
})

test("Spotify sin credenciales o sin nada activo: este PC", () => {
  assert.equal(resolverDispositivo({ ...base, esSpotify: true, connect: null })?.local, true)
})

test("Spotify con la respuesta en camino: nada", () => {
  assert.equal(resolverDispositivo({ ...base, esSpotify: true, connect: undefined }), null)
})

test("el cliente de escritorio de este PC (hostname) es este PC", () => {
  const d = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "ARCH-PC", tipo: "Computer" } })
  assert.equal(d?.nombre, NOMBRE_ESTE_PC)
})

test("unos cascos que son la salida de este PC cuentan como este PC", () => {
  const d = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "Simgot EW300-DSP", tipo: "Speaker" } })
  assert.equal(d?.local, true)
})

test("otro PC y un móvil son externos con su nombre y su glifo", () => {
  const pc = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "portatil", tipo: "Computer" } })
  assert.deepEqual([pc?.nombre, pc?.local, pc?.glifo], ["portatil", false, GLIFOS_DISPOSITIVO.pc])
  const movil = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "Pixel 8", tipo: "Smartphone" } })
  assert.deepEqual([movil?.nombre, movil?.glifo], ["Pixel 8", GLIFOS_DISPOSITIVO.movil])
})

test("auriculares externos por el nombre; tipo desconocido cae a altavoz", () => {
  const b = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "Galaxy Buds2", tipo: "Unknown" } })
  assert.equal(b?.glifo, GLIFOS_DISPOSITIVO.auriculares)
  const x = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: "Salón", tipo: "Raro" } })
  assert.equal(x?.glifo, GLIFOS_DISPOSITIVO.altavoz)
})

test("un nombre corto no casa con una salida local por casualidad", () => {
  assert.equal(casaConSalidaLocal("TV", ["LG TV HDMI"]), false)
  assert.equal(casaConSalidaLocal("WH-1000XM4", ["WH-1000XM4 Estéreo"]), true)
})

test("parseo de /me/player", () => {
  assert.equal(parsearDispositivoConnect(""), null)
  assert.equal(parsearDispositivoConnect("no json"), null)
  assert.deepEqual(
    parsearDispositivoConnect(JSON.stringify({ device: { name: "Pixel", type: "Smartphone", is_active: true } })),
    { nombre: "Pixel", tipo: "Smartphone" },
  )
})

test("una respuesta de /me/player sin aparato o con campos raros no revienta", () => {
  for (const cuerpo of ["{}", '{"device":null}', '{"device":{"name":3}}', "[]", "null"]) {
    assert.equal(parsearDispositivoConnect(cuerpo), null, cuerpo)
  }
  assert.deepEqual(parsearDispositivoConnect('{"device":{"name":"Salón"}}'), { nombre: "Salón", tipo: "" })
})

test("un aparato externo sin nombre se describe por su tipo", () => {
  const d = resolverDispositivo({ ...base, esSpotify: true, connect: { nombre: " ", tipo: "TV" } })
  assert.equal(d?.nombre, "Televisión")
})
