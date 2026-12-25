// Cada efector de la suspensión falsa apaga algo y debe devolver SOLO lo que él cambió: si no,
// el equipo sale con apps congeladas o aparatos apagados, o se pisa lo que puso el usuario.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import {
  bombear, createState, ejecutados, execAsync, ficheros, Gio, GLib, sistema, simular,
} from "../_falsos.ts"

// Estado del "equipo" falso.
const [tlpMode, ponerTlp] = createState<"normal" | "ahorro">("normal")
const [tlpBusy, ocupado] = createState(false)
const ordenesTlp: string[] = []
const altavoz = { mute: false }
const bt = { adapter: {}, isPowered: true }
const notifd = {
  oyentes: [] as (() => void)[],
  valor: false,
  get dontDisturb() { return this.valor },
  set dontDisturb(v: boolean) { if (v === this.valor) return; this.valor = v; this.oyentes.forEach((f) => f()) },
  connect(_s: string, fn: () => void) { this.oyentes.push(fn) },
}
const ajustes = {
  sfLeds: createState(true), sfTlp: createState("ahorro"), sfPpd: createState("power-saver"),
  sfBt: createState(true), sfAudio: createState(true), sfDnd: createState(true),
  sfApps: createState<string[]>([]),
}
sistema.programas.add("powerprofilesctl")

const config = {
  sfApagarLeds: ajustes.sfLeds[0], sfPerfilTlp: ajustes.sfTlp[0], sfPerfilEnergia: ajustes.sfPpd[0],
  sfApagarBluetooth: ajustes.sfBt[0], sfSilenciarAudio: ajustes.sfAudio[0], sfNoMolestar: ajustes.sfDnd[0],
  sfAppsCongeladas: ajustes.sfApps[0],
}
simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  "gi://AstalWp": { default: { get_default: () => ({ audio: { defaultSpeaker: altavoz } }) } },
  "gi://AstalBluetooth": { default: { get_default: () => bt } },
  "gi://AstalNotifd": { default: { get_default: () => notifd } },
  "ags/process": { execAsync },
  "../powerState": config,
  "../tlp": {
    tlpAvailable: true, tlpBusy, tlpMode,
    setTlpMode: (m: "normal" | "ahorro") => {
      if (tlpBusy.get() || m === tlpMode.get()) return
      ordenesTlp.push(m); ponerTlp(m)
    },
  },
})
const raiz = "../../../../../ags/servicios/energia/suspensionFalsa"
const { efectorLeds } = await import(`${raiz}/leds.ts`)
const { efectorTlp } = await import(`${raiz}/tlp.ts`)
const { efectorPerfilEnergia } = await import(`${raiz}/perfilEnergia.ts`)
const { efectorBluetooth } = await import(`${raiz}/bluetooth.ts`)
const { efectorAudio } = await import(`${raiz}/audio.ts`)
const { efectorCongelarApps } = await import(`${raiz}/congelarApps.ts`)
const { efectorDnd, silencioDeSuspensionFalsa } = await import(`${raiz}/dnd.ts`)

const ordenes = () => ejecutados.map((a) => a.join(" "))
beforeEach(() => {
  ejecutados.length = 0; ordenesTlp.length = 0
  sistema.responder = () => ""
})

// ── LEDs ─────────────────────────────────────────────────────────────────────
function led(nombre: string, brillo: number, trigger = "[none] kbd-capslock") {
  ficheros.set(`/sys/class/leds/${nombre}/brightness`, `${brillo}\n`)
  ficheros.set(`/sys/class/leds/${nombre}/trigger`, `${trigger}\n`)
}

test("LEDs: apaga solo los encendidos apagables y repone su valor exacto", async () => {
  led("kbd_backlight", 2); led("input3::capslock", 1); led("phy0-led", 1, "none [phy0tx]")
  led("apagado", 0); led("tocado_por_usuario", 3)
  await efectorLeds.aplicar()
  assert.deepEqual(ejecutados.map((a) => [a[4], a[7]]).sort(),
    [["kbd_backlight", "0"], ["phy0-led", "0"], ["tocado_por_usuario", "0"]])
  ejecutados.length = 0
  led("kbd_backlight", 0); led("phy0-led", 0, "none [phy0tx]"); led("tocado_por_usuario", 1)
  await efectorLeds.restaurar()
  assert.deepEqual(ejecutados.map((a) => [a[4], a[7]]).sort(), [["kbd_backlight", "2"], ["phy0-led", "1"]])
})

// ── TLP ──────────────────────────────────────────────────────────────────────
test("TLP: impone y revierte; si el usuario lo cambió a mano, no lo toca", async () => {
  ponerTlp("normal")
  await efectorTlp.aplicar()
  await efectorTlp.restaurar()
  assert.deepEqual(ordenesTlp, ["ahorro", "normal"])
  ordenesTlp.length = 0
  await efectorTlp.aplicar()
  ponerTlp("normal")
  await efectorTlp.restaurar()
  assert.deepEqual(ordenesTlp, ["ahorro"])
})

test("TLP ocupado al entrar: no se atribuye el cambio que estaba haciendo otro", async () => {
  ponerTlp("normal"); ocupado(true)          // el ahorro está aplicando "ahorro"
  const p = efectorTlp.aplicar()
  ponerTlp("ahorro"); ocupado(false)
  await bombear(p)
  await efectorTlp.restaurar()
  assert.equal(tlpMode.get(), "ahorro")
  assert.deepEqual(ordenesTlp, [])
})

test("TLP que no se libera: no apunta un cambio que no llegó a hacer", async () => {
  ponerTlp("normal"); ocupado(true)
  await bombear(efectorTlp.aplicar())
  ponerTlp("ahorro"); ocupado(false)         // lo termina otro, después
  await efectorTlp.restaurar()
  assert.deepEqual(ordenesTlp, [])
})

// ── power-profiles-daemon ────────────────────────────────────────────────────
test("perfil de energía: vuelve al anterior solo si sigue el nuestro", async () => {
  let perfil = "performance"
  sistema.responder = (a) => {
    if (a[1] === "set") perfil = a[2]
    return `${perfil}\n`
  }
  await efectorPerfilEnergia.aplicar()
  assert.equal(perfil, "power-saver")
  await efectorPerfilEnergia.restaurar()
  assert.equal(perfil, "performance")
  await efectorPerfilEnergia.aplicar()
  perfil = "balanced"
  await efectorPerfilEnergia.restaurar()
  assert.equal(perfil, "balanced")
})

test("perfil de energía: si fijarlo o leerlo falla, no hay nada que restaurar", async () => {
  sistema.responder = (a) => { if (a[1] === "set") throw new Error("no"); return "balanced" }
  await efectorPerfilEnergia.aplicar()
  sistema.responder = () => { throw new Error("sin demonio") }
  await efectorPerfilEnergia.aplicar()
  ejecutados.length = 0
  await efectorPerfilEnergia.restaurar()
  assert.deepEqual(ejecutados, [])
})

// ── Bluetooth y audio ────────────────────────────────────────────────────────
test("Bluetooth: solo vuelve a encender el que apagó él", async () => {
  bt.isPowered = false
  await efectorBluetooth.aplicar()
  efectorBluetooth.restaurar()
  assert.deepEqual(ordenes(), [])
  bt.isPowered = true
  await efectorBluetooth.aplicar()
  bt.isPowered = false
  efectorBluetooth.restaurar()
  await bombear(new Promise<void>((r) => GLib.timeout_add(0, 0, () => { r(); return false })))
  await bombear(new Promise<void>((r) => GLib.timeout_add(0, 0, () => { r(); return false })))
  assert.deepEqual(ordenes(),
    ["bluetoothctl power off", "rfkill unblock bluetooth", "bluetoothctl power on"])
})

test("audio: no desilencia lo que el usuario ya tenía en silencio", () => {
  altavoz.mute = true
  efectorAudio.aplicar(); efectorAudio.restaurar()
  assert.equal(altavoz.mute, true)
  altavoz.mute = false
  efectorAudio.aplicar()
  assert.equal(altavoz.mute, true)
  efectorAudio.restaurar()
  assert.equal(altavoz.mute, false)
})

// ── No molestar ──────────────────────────────────────────────────────────────
test("No molestar: lo quita si lo puso él; si lo tocó el usuario, manda el usuario", () => {
  notifd.dontDisturb = false
  efectorDnd.aplicar()
  assert.equal(notifd.dontDisturb, true)
  assert.equal(silencioDeSuspensionFalsa(), true)
  efectorDnd.restaurar()
  assert.equal(notifd.dontDisturb, false)

  efectorDnd.aplicar()
  notifd.dontDisturb = false               // el usuario lo apaga estando dentro
  assert.equal(silencioDeSuspensionFalsa(), false)
  notifd.dontDisturb = true                // y lo vuelve a encender: ya es suyo
  efectorDnd.restaurar()
  assert.equal(notifd.dontDisturb, true)

  efectorDnd.aplicar()                     // ya estaba puesto antes de entrar
  efectorDnd.restaurar()
  assert.equal(notifd.dontDisturb, true)
})

// ── Congelar apps ────────────────────────────────────────────────────────────
const SCOPES = [
  "app-demo-1001.scope loaded active running Demo",
  "app-otra-1002.scope loaded active running Otra",
  "app-pipewire-1003.scope loaded active running PipeWire",
  "app-Hyprland-1004.scope loaded active running Compositor",
  "session-2.scope loaded active running Sesión",
].join("\n")

test("congelar: solo la lista, nunca el compositor ni el audio, y siempre descongela lo suyo", async () => {
  sistema.responder = (a) => (a[2] === "list-units" ? SCOPES : "")
  ajustes.sfApps[1](["demo", "pipewire", "hyprland", "session"])
  await efectorCongelarApps.aplicar()
  assert.deepEqual(ordenes().filter((o) => o.includes("freeze")), ["systemctl --user freeze app-demo-1001.scope"])
  ejecutados.length = 0
  ajustes.sfApps[1]([])                    // vaciada con la suspensión falsa puesta
  await efectorCongelarApps.restaurar()
  assert.deepEqual(ordenes(), ["systemctl --user thaw app-demo-1001.scope"])
})

test("congelar: si systemctl no lista, ni congela ni revienta", async () => {
  sistema.responder = () => { throw new Error("sin bus de usuario") }
  ajustes.sfApps[1](["demo"])
  await efectorCongelarApps.aplicar()
  await efectorCongelarApps.restaurar()
  assert.ok(!ordenes().some((o) => /freeze|thaw/.test(o)))
})
