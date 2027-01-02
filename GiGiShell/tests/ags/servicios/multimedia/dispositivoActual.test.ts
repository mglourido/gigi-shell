// «Dónde suena»: la Web API de Spotify solo se consulta con alguien mirando, sin sondeos.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, turno, vencer } from "../energia/_falsos.ts"

const [estadoSpotify, ponerEstado] = createState<any>(null)
let us = 10_000_000, consultas = 0, configurado = true
let respuesta: () => Promise<unknown> = async () => ({ nombre: "Altavoz salón", tipo: "Speaker" })
const resueltos: any[] = []
let altavoz: any = {
  description: "Tarjeta interna", name: "alsa_output.falso",
  get_pw_property: () => "Auriculares inventados",
}
const wireplumber = { audio: { get defaultSpeaker() { return altavoz } } }
simular({
  "gi://GLib": { default: { ...GLib, get_monotonic_time: () => us, get_host_name: () => "equipo-falso" } },
  "gi://AstalWp": { default: { get_default: () => wireplumber } },
  ags: { createState },
  "../multimedia/mpris": { estadoSpotify },
  "./SpotifyService": {
    leerDispositivoActivo: async () => {
      if (!configurado) return null
      consultas++
      return respuesta()
    },
  },
  "./dispositivoReproduccion": { resolverDispositivo: (x: unknown) => { resueltos.push(x); return "resuelto" } },
})
const m = await import("../../../../ags/servicios/multimedia/dispositivoActual.ts")
const pista = (id: string, reproduciendo = true) => ({ trackIdCrudo: id, reproduciendo, esSpotify: true })
const atender = async () => { vencer(); await turno(); await turno() }
beforeEach(() => { us += 10_000_000 })

test("sin nadie mirando no se pregunta, cambie lo que cambie", async () => {
  ponerEstado(pista("1")); ponerEstado(pista("2")); await atender()
  assert.equal(consultas, 0)
})

test("al hacerse visible pregunta, y con cambios de pista una vez por ráfaga", async () => {
  const soltar = m.pedirDispositivo(); await atender()
  assert.equal(consultas, 1)
  assert.deepEqual(m.cambiosDispositivo.get(), { nombre: "Altavoz salón", tipo: "Speaker" })
  ponerEstado(pista("3")); ponerEstado(pista("4"))
  assert.equal(relojes.size, 1)
  await atender()
  ponerEstado(pista("4")); await atender()
  assert.equal(consultas, 2)
  soltar(); soltar()
  ponerEstado(pista("5")); await atender()
  assert.equal(consultas, 2)
})

test("una respuesta reciente no se repite", async () => {
  us -= 10_000_000
  const soltar = m.pedirDispositivo(); await atender()
  const n = consultas
  us += 1_000_000
  const otra = m.pedirDispositivo(); await atender()
  assert.equal(consultas, n)
  soltar(); otra()
})

test("sin cuenta o con error, null; sin Spotify, desconocido", async () => {
  let soltar = m.pedirDispositivo()
  configurado = false; await atender()
  assert.equal(m.cambiosDispositivo.get(), null)
  soltar(); us += 10_000_000
  configurado = true; respuesta = async () => { throw new Error("429") }
  soltar = m.pedirDispositivo(); await atender()
  assert.equal(m.cambiosDispositivo.get(), null)
  soltar()
  ponerEstado(null)
  assert.equal(m.cambiosDispositivo.get(), undefined)
})

test("describe con los nombres de la salida local, el más legible primero", () => {
  assert.equal(m.describirDispositivo(null), null)
  assert.equal(m.describirDispositivo(pista("1") as any), "resuelto")
  assert.deepEqual(resueltos.at(-1), {
    esSpotify: true, connect: undefined, hostname: "equipo-falso",
    salidasLocales: ["Auriculares inventados", "Tarjeta interna", "alsa_output.falso"],
  })
  altavoz = null
  m.describirDispositivo(pista("1") as any)
  assert.deepEqual(resueltos.at(-1).salidasLocales, [])
})
