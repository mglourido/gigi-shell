// notifications.json: las notificaciones guardadas y los ajustes por app, más el estado del panel.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/notifications.json"
let disco: unknown
const guardados: [string, any][] = []
const [suspendido, suspender] = createState(false)
let programado: () => unknown = () => null
let programaciones = 0
simular({
  ags: { createState }, "gi://GLib": { default: GLib },
  "../../../servicios/energia/powerState.ts": { notifProcessingSuspended: suspendido },
  "../../../servicios/almacenamiento/json.ts": {
    cargarJson: (_r: string, f: unknown) => disco ?? f, cargarJsonCrudo: () => null,
    saveJsonAsync: (r: string, d: unknown, _l: string, _m: unknown, fin?: (ok: boolean) => void) => { guardados.push([r, d]); fin?.(true) },
    crearGuardadoJsonProgramado: (_r: string, _l: string, _ms: number, datos: () => unknown) => {
      programado = datos; return () => programaciones++
    },
  },
})
console.error = () => {}
const n = (id: number, appName = "Chat", extra: object = {}) =>
  ({ id, appName, appIcon: "", summary: "Hola", body: "", timestamp: Date.now(), read: false, urgency: 1, actions: [], ...extra })
disco = { notifications: [n(1), n(2, "Correo")], appSettings: { Chat: { muted: true, importance: "low", showOnLockscreen: false, color: "#111111" } } }
const s = await import("../../../../../ags/modulos/notificaciones/store.ts")

test("al cargar completa los metadatos que falten", () => {
  const [primera] = s.notifications.get()
  assert.deepEqual([primera.meta.lifetime, primera.meta.dedupKey, primera.meta.matchedRules], ["persistent", "chat hola", []])
  assert.deepEqual(s.getAppsWithNotifs(), ["all", "Chat", "Correo"])
})

test("leer, borrar y seleccionar programan el guardado", () => {
  s.markRead(1)
  assert.deepEqual(s.notifications.get().map((x) => x.read), [true, false])
  s.markAllRead()
  assert.ok(s.notifications.get().every((x) => x.read))
  s.replaceNotifications([n(1), n(2), n(3), n(4)] as any)
  s.setSelectedIds(new Set([2, 3]))
  s.removeNotification(2)
  assert.deepEqual([...s.selectedIds.get()], [3])
  s.clearSelected()
  assert.deepEqual([s.notifications.get().map((x) => x.id), s.selectedIds.get().size], [[1, 4], 0])
  s.clearAllNotifications()
  assert.deepEqual(s.notifications.get(), [])
  assert.equal(programaciones, 6)
})

test("se guardan como mucho 200, las últimas, con los ajustes por app", () => {
  s.setNotifications(Array.from({ length: 230 }, (_, i) => n(i)) as any)
  s.updateAppSettings("Nueva", { color: "#222222" })
  const datos = programado() as any
  assert.deepEqual([datos.notifications.length, datos.notifications[0].id], [200, 30])
  assert.deepEqual(datos.appSettings.Nueva, { muted: false, importance: "normal", showOnLockscreen: true, color: "#222222" })
  s.updateAppSettings("Chat", { muted: false })
  assert.equal((programado() as any).appSettings.Chat.color, "#111111")
  let ok = false
  s.guardarAlmacenYa((r) => { ok = r })
  assert.deepEqual([guardados.at(-1)![0], ok], [RUTA, true])
})

test("color: el de la regla, el de la app y si no el de su categoría", () => {
  assert.equal(s.resolveNotifColor({ appName: "Chat", meta: { color: "#abcdef" } }), "#abcdef")
  assert.equal(s.resolveNotifColor({ appName: "Chat" }), "#111111")
  assert.equal(s.resolveAppColor("Telegram"), "#a6e3a1")
  assert.equal(s.resolveAppColor("Thunderbird"), "#89b4fa")
  assert.match(s.resolveAppColor("xyzzy"), /^#[0-9a-f]{6}$/)
  assert.equal(s.resolveAppColor("xyzzy"), s.resolveAppColor("XYZZY"))
  assert.deepEqual([s.getAppIcon("Spotify"), s.getAppIcon("xyzzy")], ["󰓇", "󰂚"])
})

test("tiempo relativo", () => {
  const hace = (seg: number) => s.getRelativeTime(Date.now() - seg * 1000)
  assert.deepEqual([hace(5), hace(125), hace(7300), hace(3 * 86400 + 10)], ["ahora", "2m", "2h", "3d"])
})

test("el reloj de «hace x» solo corre con el panel abierto y sin ahorro", () => {
  relojes.clear()
  const antes = s.timeTick.get()
  s.openNotifPanel()
  assert.deepEqual([relojes.size, s.timeTick.get()], [1, antes + 1])
  suspender(true)
  assert.equal(relojes.size, 0)
  suspender(false); vencer()
  assert.ok(s.timeTick.get() >= antes + 3)
  s.setSelectionMode(true); s.setSelectedIds(new Set([1]))
  s.closeNotifPanel()
  assert.deepEqual([relojes.size, s.selectionMode.get(), s.selectedIds.get().size], [0, false, 0])
})
