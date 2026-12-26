import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

process.env.TZ = "Europe/Madrid"
const local = (t: string) => new Date(t.replace(" ", "T") + ":00").getTime()
mock.timers.enable({ apis: ["Date"], now: local("2027-01-04 06:00") })
const reloj = (t: string, ms = 0) => mock.timers.setTime(local(t) + ms)

const [ticReloj, ponerTic] = createState(0)
const tic = (t: string, ms = 0) => { reloj(t, ms); ponerTic(ticReloj.get() + 1) }
const alDespertar: (() => void)[] = []
const esperas: number[] = []

simular({
  "gi://GLib": { default: { ...GLib, timeout_add: (p: number, ms: number, fn: () => unknown) => { esperas.push(ms); return GLib.timeout_add(p, ms, fn) } } },
  ags: { createState },
  "ags/process": { execAsync },
  "../../../servicios/sistema/reloj.ts": { ticReloj },
  "../../../servicios/sistema/reanudacion.ts": { alReanudar: (f: () => void) => alDespertar.push(f) },
  "../../../servicios/almacenamiento/json.ts": {
    rutaConfig: (n: string) => `/falso/${n}`,
    crearGuardadoJsonProgramado: () => () => {},
    // Fichero a medio romper: lo ilegible se descarta y lo demás se conserva.
    cargarJsonCrudo: () => ({
      version: 1,
      alarmas: [
        null, "basura", { id: "", hora: "07:00" }, { id: "mala", hora: "7:00", tipo: "semanal" },
        { id: "sinfecha", hora: "07:00", tipo: "puntual" },
        { id: "vieja", hora: "07:00", tipo: "puntual", fecha: "2026-12-01", sonido: "/falso/viejo.ogg" },
        { id: "diaria", hora: "07:00", tipo: "semanal", dias: [6, 0, 0, 9, "1", 1, 2, 3, 4, 5], sonido: "" },
      ],
    }),
  },
})
const estado = await import("../../../../../ags/modulos/calendario/reloj/estadoReloj.ts")

const avisos = () => ejecutados.splice(0).map((argv) => argv.at(-2))
const alarma = (id: string) => estado.alarmas.get().find((a) => a.id === id)!

test("carga: descarta lo ilegible, sanea los días y apaga la puntual vencida", () => {
  assert.deepEqual(estado.alarmas.get().map((a) => a.id), ["vieja", "diaria"])
  assert.equal(alarma("vieja").activa, false)
  assert.deepEqual((alarma("diaria") as { dias: number[] }).dias, [0, 1, 2, 3, 4, 5, 6])
  assert.equal(alarma("diaria").sonido, undefined)
  assert.equal(alarma("vieja").sonido, "/falso/viejo.ogg")
})

test("cada alarma suena una vez en su minuto; la puntual se apaga y la suspensión no la dispara tarde", () => {
  estado.inicializarReloj()
  estado.inicializarReloj() // idempotente: no puede duplicar las alertas
  estado.anadirAlarma({ id: "cita", etiqueta: "Cita", hora: "07:00", activa: true, tipo: "puntual", fecha: "2027-01-04" })
  tic("2027-01-04 06:59")
  assert.deepEqual(avisos(), [])
  tic("2027-01-04 07:00", 12)
  assert.deepEqual(avisos(), ["Alarma", "Cita"])
  tic("2027-01-04 07:01", 12)
  assert.deepEqual(avisos(), [])
  assert.equal(alarma("cita").activa, false)

  estado.actualizarAlarma("cita", { activa: true, hora: "09:00" })
  tic("2027-01-04 11:00") // despierta dos horas tarde
  assert.deepEqual(avisos(), [])
  assert.equal(alarma("cita").activa, false)
  tic("2027-01-05 07:00", 5) // la diaria sigue viva
  assert.deepEqual(avisos(), ["Alarma"])
})

test("temporizador: vence una sola vez y vuelve a su duración", () => {
  reloj("2027-01-05 10:00")
  estado.fijarDuracionTemporizador(60 * 60_000)
  estado.iniciarTemporizador()
  assert.ok(esperas.at(-1)! <= 15 * 60_000, "la espera va troceada")
  reloj("2027-01-05 10:15"); vencer()
  assert.deepEqual(avisos(), [])
  reloj("2027-01-05 11:00"); vencer(); vencer()
  assert.deepEqual(avisos(), ["Temporizador terminado"])
  assert.equal(estado.temporizador.get().estado, "parado")
  assert.equal(estado.restanteTemporizadorAhora(), 60 * 60_000)
})

test("temporizador vencido durante una suspensión: avisa al despertar, no minutos después", () => {
  reloj("2027-01-05 12:00")
  estado.fijarDuracionTemporizador(10 * 60_000)
  estado.iniciarTemporizador()
  reloj("2027-01-05 13:00")
  for (const f of alDespertar) f()
  assert.ok(esperas.at(-1)! <= 1000, `espera rearmada: ${esperas.at(-1)}`)
  assert.equal(relojes.size, 1)
  vencer()
  assert.deepEqual(avisos(), ["Temporizador terminado"])
})

test("temporizador pausado o cancelado no avisa, ni siquiera al despertar", () => {
  estado.iniciarTemporizador()
  estado.pausarTemporizador()
  for (const f of alDespertar) f()
  assert.equal(relojes.size, 0)
  estado.continuarTemporizador()
  estado.cancelarTemporizador()
  assert.equal(relojes.size, 0)
})

test("una ruta viaja como sound-file y un nombre de tema como sound-name", () => {
  // Cruzados no dan error: simplemente no suena.
  reloj("2027-01-06 05:00")
  estado.establecerAlarmas([
    { id: "ruta", etiqueta: "", hora: "05:01", activa: true, tipo: "puntual", fecha: "2027-01-06", sonido: "/falso/aviso.ogg" },
    { id: "tema", etiqueta: "", hora: "05:01", activa: true, tipo: "puntual", fecha: "2027-01-06" },
  ])
  tic("2027-01-06 05:01")
  const pistas = ejecutados.splice(0).map((argv) => argv.find((a) => a.includes(":sound-")))
  assert.deepEqual(pistas, ["string:sound-file:/falso/aviso.ogg", "string:sound-name:alarm-clock-elapsed"])
})

test("borrar una alarma quita esa y solo esa", () => {
  const ids = () => estado.alarmas.get().map((a) => a.id)
  assert.deepEqual(ids(), ["ruta", "tema"])
  estado.eliminarAlarma("ruta")
  assert.deepEqual(ids(), ["tema"])
  estado.eliminarAlarma("no-existe")
  assert.deepEqual(ids(), ["tema"])
})
