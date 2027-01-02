// La fuente expone snapshots estables y una baja segura sin filtrar objetos de AstalBattery.
import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { simular } from "./_falsos.ts"

let obtenerDefault: () => any = () => bateria
let siguienteId = 0
let conectarFalla: string | null = null
const conectadas = new Map<number, { senal: string; fn: () => void }>()
const desconectadas: number[] = []
const bateria: any = {
  isPresent: true,
  charging: false,
  percentage: 0.496,
  state: 4,
  timeToFull: 120,
  timeToEmpty: 0,
  energyRate: 7.5,
  connect(senal: string, fn: () => void) {
    if (senal === conectarFalla) throw new Error("señal no disponible")
    const id = ++siguienteId
    conectadas.set(id, { senal, fn })
    return id
  },
  disconnect(id: number) {
    desconectadas.push(id)
    conectadas.delete(id)
    if (id === 1) throw new Error("la señal ya se había desconectado")
  },
}

simular({
  "gi://AstalBattery": { default: { State: { FULLY_CHARGED: 4 }, get_default: () => obtenerDefault() } },
})

let instancia = 0
const cargar = () => import(`../../../../ags/servicios/energia/fuenteBateria.ts?caso=${++instancia}`)

beforeEach(() => {
  obtenerDefault = () => bateria
  bateria.isPresent = true
  bateria.charging = false
  bateria.percentage = 0.496
  bateria.state = 4
  bateria.timeToFull = 120
  bateria.timeToEmpty = 0
  bateria.energyRate = 7.5
  siguienteId = 0
  conectarFalla = null
  conectadas.clear()
  desconectadas.length = 0
})

test("publica un snapshot plano, redondea el porcentaje y reconoce carga completa", async () => {
  const fuente = await cargar()
  assert.deepEqual(fuente.leerDatosBateria(), {
    presente: true,
    cargando: false,
    fraccion: 0.496,
    porcentaje: 50,
    completa: true,
    tiempoHastaCarga: 120,
    tiempoHastaDescarga: 0,
    tasaEnergia: 7.5,
  })

  bateria.state = 2
  bateria.charging = true
  assert.deepEqual(
    [fuente.leerDatosBateria()?.cargando, fuente.leerDatosBateria()?.completa],
    [true, false],
  )
})

test("valores nulos de Astal se convierten en cero sin ocultar una batería presente al 0 %", async () => {
  const fuente = await cargar()
  bateria.percentage = null
  bateria.timeToFull = null
  bateria.timeToEmpty = undefined
  bateria.energyRate = null
  assert.deepEqual(fuente.leerDatosBateria(), {
    presente: true,
    cargando: false,
    fraccion: 0,
    porcentaje: 0,
    completa: true,
    tiempoHastaCarga: 0,
    tiempoHastaDescarga: 0,
    tasaEnergia: 0,
  })
})

test("si Astal no entrega batería, la lectura es nula y observar devuelve una baja inocua", async () => {
  obtenerDefault = () => null
  const fuente = await cargar()
  assert.equal(fuente.leerDatosBateria(), null)
  assert.doesNotThrow(() => fuente.observarBateria(["notify::percentage"], () => assert.fail("no debe avisar"))())
  assert.equal(conectadas.size, 0)
})

test("una señal no disponible no impide conectar las demás ni suelta la baja tras un error", async () => {
  conectarFalla = "notify::charging"
  const fuente = await cargar()
  let cambios = 0
  const baja = fuente.observarBateria(
    ["notify::percentage", "notify::charging", "notify::state"],
    () => cambios++,
  )
  assert.equal(conectadas.size, 2)
  conectadas.get(2)?.fn()
  assert.equal(cambios, 1)

  assert.doesNotThrow(baja)
  assert.deepEqual(desconectadas, [1, 2], "un fallo al desconectar no deja la siguiente señal colgada")
  assert.equal(conectadas.size, 0)
})

test("un fallo al inicializar Astal se trata como ausencia de batería", async () => {
  obtenerDefault = () => { throw new Error("UPower no está disponible") }
  const fuente = await cargar()
  assert.equal(fuente.leerDatosBateria(), null)
})
