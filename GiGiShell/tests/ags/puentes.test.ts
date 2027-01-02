// `ags request <nombre>` solo llega si el nombre está en la tabla: un atajo con un nombre que no
// existe responde «unknown request» con código 0 y no falla a la vista.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { RAIZ, ejecutados, execAsync, GLib, simular } from "./servicios/energia/_falsos.ts"

const nada = () => {}
let explota = false
let real = false
simular({
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "./modulos/cuenta-atras/puente": { abrirDesdeFuera: (a: string[]) => a.join("|"), cerrarDesdeFuera: () => "ok" },
  "./modulos/osd/OSD": { showOSD: () => { if (explota) throw new Error("rota") } },
  "./modulos/osd/MicOSD": { showMicOSD: nada },
  "./modulos/orion/state": { togglePanel: nada },
  "./servicios/energia/mantenerDespierto": { fijarBloquearApagado: nada },
  "./servicios/energia/suspensionFalsa": { alternarSuspensionFalsa: () => false, entrarSuspensionFalsa: () => Promise.resolve() },
  "./powerState": { sfSustituirReal: { get: () => !real } },
  "./suspensionFalsa": { alternarSuspensionFalsa: () => false, entrarSuspensionFalsa: async () => {} },
  "./estado/shell": Object.fromEntries(["alternarBarPorTecla", "alternarMenuEnergia", "alternarPanelAjustes",
    "alternarPanelNotificaciones", "alternarQuickSettings", "stepBrightness", "toggleCalendar"].map((n) => [n, nada])),
  "./modulos/vista-escritorios/estado": { avisarVistaEscritorios: nada },
  "./modulos/notificaciones/popup/ocultacionCaptura": { mostrarPopupsTrasCaptura: nada, ocultarPopupsParaCaptura: nada },
})
const { atenderRequest } = await import("../../ags/puentes.ts")
const pedir = (...argv: string[]) => { let r = ""; atenderRequest(argv, (x) => { r = x }); return r }

function llamadas(dir: string): string[] {
  return readdirSync(`${RAIZ}${dir}`, { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith("@") ? [] : llamadas(ruta)
    if (!/\.(lua|sh|ts)$/.test(e.name)) return []
    const codigo = readFileSync(`${RAIZ}${ruta}`, "utf8").replace(/^\s*(#|--|\/\/|\*|\/\*).*$/gm, "")
    const ordenes = codigo
      .replace(/util\.script_hypr\("pedir-ags\.sh"\)\s*\.\.\s*"/g, "pedir-ags.sh ")
      .replace(/\[\[%s (cuenta-atras) /g, "[[pedir-ags.sh $1 ")
    const directas = ordenes.matchAll(/(?:ags request|pedir-ags\.sh"?|"\$PEDIR_AGS"|"\$pedir"|PEDIR_AGS \.\. ") +([a-z][a-z-]*[a-z])(?![-\w])/g)
    const vista = e.name === "vista-escritorios.lua" ? codigo.matchAll(/avisar\("([a-z-]+)"\)/g) : []
    return [...directas].map((m) => m[1]).concat([...vista].map((m) => `vista-escritorios-${m[1]}`))
  })
}

test("contrato: todo lo que piden Hyprland y los scripts está atendido", () => {
  const nombres = new Set([...llamadas("hypr"), ...llamadas("ags/modulos"), ...llamadas("ags/servicios")])
  assert.ok(nombres.size >= 20, `solo se han encontrado ${nombres.size}: ¿cambió la forma de llamar?`)
  for (const n of nombres) assert.notEqual(pedir(n), "unknown request", n)
  const registradas = [...readFileSync(`${RAIZ}ags/puentes.ts`, "utf8").matchAll(/^  \["([a-z-]+)"/gm)].map((m) => m[1])
  assert.deepEqual(registradas.filter((n) => !nombres.has(n)), [], "peticiones que nadie envía")
})

test("desconocido, argumentos y errores: siempre hay respuesta", () => {
  assert.equal(pedir("no-existe"), "unknown request")
  assert.equal(pedir(), "unknown request")
  assert.equal(pedir("cuenta-atras", "a", "b"), "a|b")
  explota = true
  assert.match(pedir("volume-osd"), /^error: /)
})

test("el IPC conserva la decisión entre suspensión falsa y real", () => {
  ejecutados.length = 0
  assert.equal(pedir("suspend"), "falsa")
  assert.deepEqual(ejecutados, [])
  real = true
  assert.equal(pedir("suspend"), "real")
  assert.match(ejecutados.at(-1)![0], /\/hypr\/scripts\/accion-energia\.sh$/)
  assert.equal(ejecutados.at(-1)![1], "suspend")
})
