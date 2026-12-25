import test from "node:test"
import assert from "node:assert/strict"
import {
  candidatosTema, comandoReproduccion, decidirSonido, expandirRuta, SONIDO_ALARMA, type EntradaSonido,
} from "../../../../../ags/modulos/notificaciones/sonido/decision.ts"

const decidir = (extra: Partial<EntradaSonido>) => decidirSonido({ noMolestar: false, muteAudio: false, ...extra })
const motivo = (extra: Partial<EntradaSonido>) => {
  const d = decidir(extra)
  return d.reproducir ? "suena" : d.motivo
}

test("sin pedirlo no suena nada, ni siquiera una crítica", () => {
  assert.equal(motivo({ urgencia: 2, soundName: "  ", soundFile: "" }), "sin-sonido")
})

test("No molestar y silencio por regla callan también el sonido puesto a mano", () => {
  assert.equal(motivo({ sonidoRegla: "/a.ogg", noMolestar: true, urgencia: 2 }), "no-molestar")
  assert.equal(motivo({ sonidoRegla: "/a.ogg", muteAudio: true }), "regla")
  assert.equal(motivo({ soundName: "bell", suppressSound: true }), "suppress-sound")
  assert.equal(motivo({ soundName: "bell", suppressSound: true, sonidoRegla: "/a.ogg" }), "suena")
  assert.deepEqual(decidir({ soundName: "bell", soundFile: "/e.ogg", sonidoRegla: "/u.ogg" }), { reproducir: true, tipo: "archivo", recurso: "/u.ogg" })
})

test("en suspensión falsa la alarma suena y el resto calla, salvo que se pida lo contrario", () => {
  const sf = { noMolestar: true, dndSuspensionFalsa: true }
  assert.equal(motivo({ ...sf, soundFile: "/a.ogg", origen: "alarm" }), "suena")
  assert.equal(motivo({ ...sf, soundName: SONIDO_ALARMA }), "suena")
  assert.equal(motivo({ ...sf, soundName: "bell" }), "suspension-falsa")
  assert.equal(motivo({ ...sf, soundName: "bell", sfSilenciarNotificaciones: false }), "suena")
  assert.equal(motivo({ ...sf, soundName: SONIDO_ALARMA, sfSilenciarReloj: true }), "suspension-falsa")
})

test("el comando es un argv, sin shell, y solo canberra entiende nombres de tema", () => {
  const archivo = { reproducir: true, tipo: "archivo", recurso: "/x; rm -rf ~.ogg" } as const
  assert.deepEqual(comandoReproduccion(archivo, (p) => p === "paplay"), ["paplay", "/x; rm -rf ~.ogg"])
  assert.equal(comandoReproduccion(archivo, () => false), null)
  assert.equal(comandoReproduccion({ reproducir: true, tipo: "tema", recurso: "bell" }, (p) => p === "paplay"), null)
  assert.deepEqual(comandoReproduccion({ reproducir: true, tipo: "tema", recurso: "bell" }, () => true), ["canberra-gtk-play", "-i", "bell"])
})

test("un nombre de tema llegado por D-Bus no puede salirse de la carpeta de audio", () => {
  for (const malo of ["../secreto", "/etc/x", "..", ".oculto", "a/b", ""]) assert.deepEqual(candidatosTema(malo, "/audio"), [], malo)
  assert.equal(candidatosTema("alarm-clock-elapsed", "/audio")[0], "/audio/alarm-clock-elapsed.oga")
  assert.equal(expandirRuta("~/a.ogg", "/casa"), "/casa/a.ogg")
  assert.equal(expandirRuta("~otro/a", "/casa"), "~otro/a")
})
