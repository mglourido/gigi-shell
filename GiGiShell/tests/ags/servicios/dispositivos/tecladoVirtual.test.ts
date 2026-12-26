// Teclado en pantalla: unidad transitoria de systemd, ajustes de GNOME que squeekboard necesita y
// lectura de su capa en Hyprland.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular, sistema, turno } from "../energia/_falsos.ts"

const [deviceSettings, ajustar] = createState({ tecladoVirtual: false, kbLayout: "es", kbVariant: "" })
let evento: (h: unknown, n: string, d: string) => void = () => {}
const dbus: [string, string, any][] = []
let visible = false
class Variant {
  tipo: string; valor: any
  constructor(tipo: string, valor: any) { this.tipo = tipo; this.valor = valor }
  print() { return JSON.stringify(this.valor) }
}
simular({
  ags: { createState },
  "ags/process": { execAsync },
  "gi://AstalHyprland": { default: { get_default: () => ({ connect: (_s: string, f: any) => { evento = f } }) } },
  "gi://GLib": { default: { ...GLib, Variant } },
  "gi://Gio": { default: {
    DBusCallFlags: { NO_AUTO_START: 1 },
    DBus: { session: { call: (...a: any[]) => {
      dbus.push([a[2], a[3], a[4].valor])
      a.at(-1)({ call_finish: () => ({ recursiveUnpack: () => [visible] }) }, null)
    } } },
  } },
  "./service": { deviceSettings },
})
let activo = false
let capas: object = {}
sistema.responder = (a) => {
  if (a[0] === "hyprctl") return JSON.stringify(capas)
  if (a[2] === "is-active") { if (!activo) throw new Error("inactive"); return "active" }
  if (a[0] === "systemd-run") activo = true
  if (a[2] === "stop") activo = false
  return ""
}
const m = await import("../../../../ags/servicios/dispositivos/tecladoVirtual.ts")
const reposar = async () => { for (let i = 0; i < 12; i++) await turno() }
const ordenes = () => ejecutados.filter((a) => a[0] !== "hyprctl" && a[2] !== "is-active").map((a) => a.join(" "))
m.initTecladoVirtual()
await reposar()
const alArrancar = ejecutados.map((a) => a[0])
beforeEach(async () => { await reposar(); ejecutados.length = 0 })

test("apagado al arrancar: solo mira la capa", () => {
  assert.deepEqual(alArrancar, ["hyprctl"])
})

test("sin el paquete no se ofrece ni se arranca", async () => {
  assert.equal(m.tecladoVirtualInstalado(), false)
  ajustar({ tecladoVirtual: true, kbLayout: "es", kbVariant: "" }); await reposar()
  assert.deepEqual(ordenes(), [])
  ajustar({ tecladoVirtual: false, kbLayout: "es", kbVariant: "" }); await reposar()
})

test("encender copia la distribución, habilita el teclado y lanza la unidad", async () => {
  sistema.programas.add("squeekboard")
  ajustar({ tecladoVirtual: true, kbLayout: "es", kbVariant: "nodeadkeys" }); await reposar()
  assert.deepEqual(ordenes().slice(0, 2), [
    'gsettings set org.gnome.desktop.input-sources sources [["xkb","es"]]',
    "gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled true",
  ])
  const lanzar = ejecutados.find((a) => a[0] === "systemd-run")!
  assert.ok(lanzar.includes("--unit=gigishell-teclado-virtual.service"))
  assert.ok(lanzar.includes("--property=Restart=on-failure"))
  assert.ok(lanzar.includes("--setenv=WAYLAND_DISPLAY"))
  assert.equal(lanzar.at(-1), "squeekboard")
})

test("cambiar a una variante con plantilla la aplica sin relanzar; otro ajuste no hace nada", async () => {
  ajustar({ tecladoVirtual: true, kbLayout: "us", kbVariant: "colemak" }); await reposar()
  assert.match(ordenes()[0], /\[\["xkb","us\+colemak"\]\]$/)
  assert.equal(ejecutados.some((a) => a[0] === "systemd-run"), false)
  ejecutados.length = 0
  ajustar({ tecladoVirtual: true, kbLayout: "us", kbVariant: "colemak" }); await reposar()
  assert.deepEqual(ejecutados, [])
})

test("apagar deshabilita y para la unidad", async () => {
  ajustar({ tecladoVirtual: false, kbLayout: "us", kbVariant: "" }); await reposar()
  assert.deepEqual(ordenes(), [
    "gsettings set org.gnome.desktop.a11y.applications screen-keyboard-enabled false",
    "systemctl --user stop gigishell-teclado-virtual.service",
  ])
})

test("la altura del teclado sale de su capa y solo atiende a la suya", async () => {
  capas = { "eDP-1": { levels: { "2": [{ namespace: "osk", h: 280 }] } } }
  evento(null, "openlayer", "otra"); await reposar()
  assert.equal(ejecutados.length, 0)
  evento(null, "openlayer", "osk"); await reposar()
  assert.deepEqual(m.tecladoEnPantalla.get(), { conector: "eDP-1", alto: 280 })
  capas = { "eDP-1": { levels: {} } }
  evento(null, "closelayer", "osk"); await reposar()
  assert.equal(m.tecladoEnPantalla.get(), null)
})

test("el botón invierte la visibilidad por D-Bus", async () => {
  visible = false
  await m.alternarVisibilidadTeclado()
  visible = true
  await m.alternarVisibilidadTeclado()
  assert.deepEqual(dbus.filter((d) => d[1] === "SetVisible").map((d) => d[2]), [[true], [false]])
  assert.deepEqual(dbus[0], ["org.freedesktop.DBus.Properties", "Get", ["sm.puri.OSK0", "Visible"]])
})
