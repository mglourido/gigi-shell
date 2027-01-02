import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, simular, sistema } from "../energia/_falsos.ts"

simular({ "../../utilidades/ejecutar": { ejecutar: (argv: string[]) => {
  ejecutados.push(argv)
  return sistema.responder(argv)
} } })

const servicio = await import("../../../../ags/servicios/red/geolocalizacion.ts")
let respuesta = ""
let falla = false

beforeEach(() => {
  ejecutados.length = 0
  falla = false
  sistema.responder = () => { if (falla) throw new Error("sin conexión"); return respuesta }
})

test("consulta IP y normaliza campos ausentes sin filtrar respuestas inválidas", async () => {
  respuesta = JSON.stringify({ city: "Madrid", country_name: "España", latitude: 40.4, longitude: -3.7, timezone: "Europe/Madrid" })
  assert.deepEqual(await servicio.consultarUbicacionPorIp(), {
    name: "Madrid, España", latitude: 40.4, longitude: -3.7, timezone: "Europe/Madrid",
  })
  assert.deepEqual(ejecutados[0], ["curl", "-fsS", "--max-time", "6", "https://ipapi.co/json/"])
  respuesta = "[]"
  assert.equal(await servicio.consultarUbicacionPorIp(), null)
  falla = true
  assert.equal(await servicio.consultarUbicacionPorIp(), null)
})

test("busca en Open-Meteo con query codificada y descarta filas rotas", async () => {
  respuesta = JSON.stringify({ results: [
    { name: "L'Aquila", admin1: "Abruzzo", country: "Italia", latitude: 42.35, longitude: 13.4, timezone: "Europe/Rome" },
    { name: "rota", latitude: "42", longitude: 1 },
  ] })
  assert.deepEqual(await servicio.buscarCiudad(" L'Aquila "), [{
    name: "L'Aquila, Abruzzo, Italia", latitude: 42.35, longitude: 13.4, timezone: "Europe/Rome",
  }])
  assert.ok(ejecutados[0].at(-1)!.includes("name=L'Aquila"), "el apóstrofo viaja como argumento, sin shell")
  respuesta = "no json"
  assert.deepEqual(await servicio.buscarCiudad("x"), [])
  const llamadas = ejecutados.length
  assert.deepEqual(await servicio.buscarCiudad("  "), [])
  assert.equal(ejecutados.length, llamadas)
})
