import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, simular } from "../../servicios/energia/_falsos.ts"
import { evento } from "./dominio/_evento.ts"

process.env.TZ = "Europe/Madrid"
const local = (t: string) => new Date(t.replace(" ", "T") + ":00").getTime()
mock.timers.enable({ apis: ["Date"], now: local("2027-01-05 17:00") })

const [ticReloj, ponerTic] = createState(0)
const tic = (t: string, ms = 7) => { mock.timers.setTime(local(t) + ms); ponerTic(ticReloj.get() + 1) }
const reunion = evento("Reunión", "2027-01-05 18:00", "2027-01-05 19:00", { aviso: 10 })
const [eventos, ponerEventos] = createState([reunion])

let faltaBinario = false
simular({
  // Como el real: si el binario no existe, `execAsync` lanza síncrono.
  "ags/process": { execAsync: (argv: string[]) => { if (faltaBinario) throw new Error("no existe"); return execAsync(argv) } },
  "../../servicios/sistema/reloj.ts": { ticReloj },
  "./estado.ts": { eventos },
})
const { inicializarAvisosCalendario } = await import("../../../../ags/modulos/calendario/avisos.ts")
const avisos = () => ejecutados.splice(0).map((argv) => argv.at(-2))

inicializarAvisosCalendario()
inicializarAvisosCalendario()

test("el recordatorio sale en su minuto y no se repite, ni al cambiar la lista", () => {
  tic("2027-01-05 17:49")
  assert.deepEqual(avisos(), [])
  tic("2027-01-05 17:50")
  assert.deepEqual(avisos(), ["Reunión"])
  tic("2027-01-05 17:51")
  ponerEventos([reunion])
  assert.deepEqual(avisos(), [])
})

test("crear un evento con el aviso ya pasado no notifica en el acto", () => {
  mock.timers.setTime(local("2027-01-05 17:55"))
  ponerEventos([reunion, evento("Tarde", "2027-01-05 18:00", "2027-01-05 19:00", { aviso: 10 })])
  tic("2027-01-05 17:56")
  assert.deepEqual(avisos(), [])
})

test("lo vencido durante una suspensión avisa al volver solo si no ha terminado", () => {
  ponerEventos([
    evento("En curso", "2027-01-05 20:00", "2027-01-05 23:00", { aviso: 0 }),
    evento("Acabado", "2027-01-05 20:00", "2027-01-05 20:30", { aviso: 0 }),
  ])
  tic("2027-01-05 21:00")
  assert.deepEqual(avisos(), ["En curso"])
})

test("que falte notify-send no rompe el planificador", async () => {
  ponerEventos([evento("Sin binario", "2027-01-05 22:00", "2027-01-05 23:00", { aviso: 0 })])
  faltaBinario = true
  const callar = mock.method(console, "warn", () => {})
  assert.doesNotThrow(() => tic("2027-01-05 22:00"))
  await new Promise<void>((resolver) => setImmediate(resolver))
  assert.equal(callar.mock.callCount(), 1)
  callar.mock.restore()
})

test("al atrasar la hora se recompone el próximo aviso y los ya entregados no se repiten", () => {
  faltaBinario = false
  const tarde = evento("Pendiente", "2027-01-06 18:00", "2027-01-06 19:00", { aviso: 10 })
  tic("2027-01-06 20:00")
  ponerEventos([tarde])
  tic("2027-01-06 17:49")
  tic("2027-01-06 17:50")
  assert.deepEqual(avisos(), ["Pendiente"])
  tic("2027-01-06 17:49")
  tic("2027-01-06 17:50")
  assert.deepEqual(avisos(), [])
})

test("un evento que hace lanzar a la revisión no corta el tic ni se repite cada minuto", () => {
  const roto = evento("Roto", "2027-01-07 18:00", "2027-01-07 19:00", { aviso: 10 })
  tic("2027-01-07 17:00")
  ponerEventos([roto])
  Object.defineProperty(roto, "titulo", { get() { throw new Error("roto") } })
  const callar = mock.method(console, "warn", () => {})
  assert.doesNotThrow(() => tic("2027-01-07 17:50"))
  tic("2027-01-07 17:51")
  assert.equal(callar.mock.callCount(), 1)
  callar.mock.restore()
})
