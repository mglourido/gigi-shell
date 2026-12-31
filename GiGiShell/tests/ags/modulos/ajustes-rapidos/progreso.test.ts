import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { createState, onCleanup } from "../../_gtk.ts"
import { desmontar } from "../_dobles.ts"
import { GLib, relojes, simular, turno, vencer } from "../../servicios/energia/_falsos.ts"

let ahora = 0
const consultas: ((duracion: string) => void)[] = []
simular({
  ags: { createState, onCleanup },
  "gi://GLib": { default: { ...GLib, get_monotonic_time: () => ahora } },
  "./controlReproductor": {
    leerDuracionPublicada: () => new Promise<string>((resolver) => consultas.push(resolver)),
    prepararDuracionFirefox: () => false,
  },
  "../../../servicios/multimedia/controlReproductor": {
    fijarPosicion: (p: { position: number }, valor: number) => { p.position = valor; return true },
  },
})
const { usarProgreso } = await import("../../../../ags/modulos/ajustes-rapidos/reproductor/progreso.ts")
const pista = (trackid: string, length = 100) => ({
  bus_name: "org.mpris.MediaPlayer2.prueba", trackid, length, position: 0,
})
afterEach(() => {
  desmontar()
  consultas.length = 0
  ahora = 0
})

test("un arrastre y la espera de un salto pertenecen solo a la pista que los inició", () => {
  const [visible, mostrar] = createState(true)
  const progreso = usarProgreso(visible, createState(false)[0])
  const reproductor = pista("a")
  progreso.actualizar(reproductor)
  progreso.previsualizar(0.75)
  assert.equal(progreso.posicion.get(), "1:15")
  reproductor.trackid = "b"
  progreso.actualizar(reproductor)
  progreso.buscar(0.75)
  assert.equal(reproductor.position, 0)

  progreso.previsualizar(0.5)
  progreso.buscar(0.5)
  assert.equal(reproductor.position, 50)
  reproductor.position = 2
  vencer()
  assert.equal(progreso.posicion.get(), "0:50")
  ahora = 1_600_000
  vencer()
  assert.equal(progreso.posicion.get(), "0:02")
  mostrar(false)
  assert.equal(relojes.size, 0)
})

test("una duración tardía se guarda para su pista y no se aplica a la nueva", async () => {
  const progreso = usarProgreso(createState(false)[0], createState(false)[0])
  const reproductor = pista("a", 0)
  progreso.actualizar(reproductor)
  assert.equal(consultas.length, 1)
  reproductor.trackid = "b"
  reproductor.length = 20
  progreso.actualizar(reproductor)
  consultas[0]("90000000")
  await turno()
  assert.equal(progreso.duracion.get(), "0:20")
  reproductor.trackid = "a"
  reproductor.length = 0
  progreso.actualizar(reproductor)
  assert.equal(progreso.duracion.get(), "1:30")
})
