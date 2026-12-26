// Con qué programa suena cada notificación y qué pasa si falta.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, ficheros, GLib, relojes, simular, sistema, turno, vencer } from "../../../servicios/energia/_falsos.ts"

simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => ficheros.has(r) } },
  "ags/process": { execAsync }, "../../../utilidades/rutas": { RAIZ_REPO: "/falso/repo" },
})
const avisos: string[] = []
console.warn = (m: string) => avisos.push(m)
let ahora = 1_000_000
Date.now = () => (ahora += 60_000)
for (const p of ["canberra-gtk-play", "ffplay", "paplay", "pw-play", "mpv"]) sistema.programas.add(p)
const m = await import("../../../../../ags/modulos/notificaciones/sonido/reproductor.ts")
const decision = await import("../../../../../ags/modulos/notificaciones/sonido/decision.ts")
beforeEach(() => { ejecutados.length = 0; avisos.length = 0; ficheros.clear() })

const comando = (ruta: string) => decision.comandoReproduccion(
  { reproducir: true, tipo: "archivo", recurso: ruta }, (p) => sistema.programas.has(p))

test("probar un archivo: expande la tilde y lanza el reproductor", () => {
  assert.equal(m.reproducirArchivo("  ~/son.ogg "), true)
  assert.deepEqual(ejecutados, [comando("/falso/casa/son.ogg")])
  assert.equal(m.reproducirArchivo("   "), false)
  assert.equal(ejecutados.length, 1)
})

test("existeAudio", () => {
  ficheros.set("/falso/casa/a.ogg", "")
  assert.deepEqual([m.existeAudio("~/a.ogg"), m.existeAudio("~/b.ogg"), m.existeAudio(" ")], [true, false, false])
})

test("una notificación lanza un solo comando; un fallo solo avisa", async () => {
  sistema.responder = () => Promise.reject(new Error("sin dispositivo"))
  m.reproducirSonidoNotificacion({ soundFile: "~/n.ogg", origen: "app", urgencia: 1 } as any)
  while (relojes.size) vencer()
  await turno()
  assert.deepEqual(ejecutados, [comando("/falso/casa/n.ogg")])
  assert.equal(avisos.length, 1)
  sistema.responder = () => ""
})

test("un sonido de tema incluido en el repo se reproduce como archivo", () => {
  const candidato = decision.candidatosTema("campana", m.DIR_AUDIO)[0]
  ficheros.set(candidato, "")
  m.reproducirSonidoNotificacion({ soundName: "campana", origen: "app", urgencia: 1 } as any)
  while (relojes.size) vencer()
  assert.deepEqual(ejecutados, [comando(candidato)])
})

test("en la misma ráfaga la alarma gana incluso a una crítica", () => {
  while (relojes.size) vencer()
  ejecutados.length = 0
  m.reproducirSonidoNotificacion({ soundFile: "/c.ogg", origen: "app", urgencia: 2 } as any)
  m.reproducirSonidoNotificacion({ soundFile: "/alarma.ogg", origen: "alarm", urgencia: 1 } as any)
  m.reproducirSonidoNotificacion({ soundFile: "/d.ogg", origen: "app", urgencia: 2 } as any)
  while (relojes.size) vencer()
  assert.deepEqual(ejecutados.at(-1), comando("/alarma.ogg"))
})
