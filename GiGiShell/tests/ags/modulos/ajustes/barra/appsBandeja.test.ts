// tray-apps.json: qué apps de la bandeja se conocen, cuáles se ocultan y desde cuántas se pliegan.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/tray-apps.json"
let items: any[] = []
let anadido: (t: unknown, id: string) => void = () => {}
simular({
  "gi://GLib": { default: GLib }, ags: { createState },
  "gi://AstalTray": { default: { get_default: () => ({
    get_items: () => items, get_item: (id: string) => items.find((i) => i.id === id),
    connect: (_s: string, f: any) => { anadido = f },
  }) } },
})
ficheros.set(RUTA, JSON.stringify({
  known: [{ id: "viejo" }, { id: "" }, null, { id: "chat", title: "Chat", iconName: "c" }],
  hidden: ["chat", 4], overflowAt: 1,
}))
const m = await import("../../../../../ags/servicios/aplicaciones/appsBandeja.ts")
const disco = () => JSON.parse(ficheros.get(RUTA)!)

test("carga saneando", () => {
  assert.deepEqual(m.knownTrayApps.get(), [{ id: "viejo", title: "viejo", iconName: "" },
    { id: "chat", title: "Chat", iconName: "c" }])
  assert.deepEqual([m.hiddenTrayApps.get(), m.trayOverflowAt.get()], [["chat"], 2])
})

test("registra lo que aparece en la bandeja y lo persiste", () => {
  items = [{ id: "nuevo", title: "", iconName: "n" }, { id: "", title: "sin id" }]
  m.initTrayApps(); m.initTrayApps()
  assert.deepEqual(disco().known.at(-1), { id: "nuevo", title: "nuevo", iconName: "n" })
  items.push({ id: "otro", title: "Otro", iconName: "" })
  anadido(null, "otro")
  items[0] = { id: "nuevo", title: "Nuevo título", iconName: "n" }
  anadido(null, "nuevo")
  assert.deepEqual(disco().known.map((a: any) => a.title), ["viejo", "Chat", "Nuevo título", "Otro"])
})

test("ocultar, mostrar, olvidar y umbral de plegado", () => {
  m.hideTrayApp("otro"); m.hideTrayApp("otro")
  assert.deepEqual(disco().hidden, ["chat", "otro"])
  m.showTrayApp("chat")
  m.forgetTrayApp("otro")
  assert.deepEqual([disco().hidden, disco().known.map((a: any) => a.id)], [[], ["viejo", "chat", "nuevo"]])
  m.setTrayOverflowAt(7.6)
  assert.equal(disco().overflowAt, 8)
  m.setTrayOverflowAt(-1)
  assert.equal(disco().overflowAt, 2)
})
