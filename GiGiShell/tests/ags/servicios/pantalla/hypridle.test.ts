// Ajustes enseña lo que sale de `normalizarInactividad`; hypridle usa lo que `hypridle.sh` traduzca
// sobre los valores por defecto de hypridle.conf. Si los tres divergen, la UI miente.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { consolaAislada, RAIZ } from "../energia/_falsos.ts"
import { INACTIVIDAD_POR_DEFECTO, normalizarInactividad, type HypridleConfig } from "../../../../ags/servicios/pantalla/hypridle.ts"

test("cada clave mal formada cae a su valor por defecto sin arrastrar a las demás", () => {
  const cfg = normalizarInactividad({
    dpms: { timeout: 120.9, enabled: false },
    lock: { timeout: 0, enabled: true },
    suspend: { timeout: "600", enabled: true },
    bloqueoAlSuspender: "si",
  })
  assert.deepEqual(cfg, { ...INACTIVIDAD_POR_DEFECTO, dpms: { timeout: 120, enabled: false } })
  for (const basura of [null, undefined, 5, "x", []]) {
    assert.deepEqual(normalizarInactividad(basura), INACTIVIDAD_POR_DEFECTO)
  }
})

test("los valores devueltos no comparten objeto con los de fábrica", () => {
  normalizarInactividad(null).dpms.timeout = 1
  assert.equal(INACTIVIDAD_POR_DEFECTO.dpms.timeout, 600)
})

const variables = (texto: string) => Object.fromEntries(
  [...texto.matchAll(/^\$(IDLE_\w+)[ \t]*=[ \t]*(.*?)[ \t]*$/gm)].map((m) => [m[1], m[2]]))

const esperadas = (c: HypridleConfig) => ({
  IDLE_DPMS: String(c.dpms.enabled ? c.dpms.timeout : -1),
  IDLE_LOCK: String(c.lock.enabled ? c.lock.timeout : -1),
  IDLE_SUSPEND: String(c.suspend.enabled ? c.suspend.timeout : -1),
  IDLE_HIBERNATE: String(c.hibernate.enabled ? c.hibernate.timeout : -1),
  IDLE_ANTES_DE_DORMIR: c.bloqueoAlSuspender ? "loginctl lock-session" : "",
})

const consola = consolaAislada(["jq", "mkdir", "mktemp", "mv", "sleep"])
if (consola.faltan.length) consola.borrar()

test("hypridle.sh usa los mismos tiempos que enseña Ajustes", { skip: consola.faltan.length > 0 }, (t) => {
  t.after(consola.borrar)
  consola.falso("pkill", "exit 1")
  consola.falso("pgrep", "exit 1")
  consola.anotar("hypridle")
  const fabrica = variables(readFileSync(join(RAIZ, "hypr/hypridle.conf"), "utf8"))
  assert.deepEqual(fabrica, esperadas(INACTIVIDAD_POR_DEFECTO), "hypridle.conf y el modelo divergen")

  const casos: (string | null)[] = [
    null, "{roto", "[]", "7", "{}",
    JSON.stringify({ dpms: { timeout: 90.7, enabled: true }, lock: { timeout: 100, enabled: false }, bloqueoAlSuspender: true }),
    JSON.stringify({ dpms: { timeout: 0.5, enabled: true }, lock: 5, suspend: { timeout: "9", enabled: true }, hibernate: { timeout: 7200, enabled: true } }),
    JSON.stringify({ dpms: null, suspend: { timeout: 1200 }, bloqueoAlSuspender: false }),
  ]
  for (const json of casos) {
    consola.escribir(".config/gigishell/inactividad.json", json ?? "")
    const { ordenes } = consola.ejecutar("hypr/scripts/hypridle.sh")
    assert.match(ordenes, /^hypridle/, "hypridle tiene que arrancar aunque el JSON esté roto")
    const derivado = variables(readFileSync(join(consola.casa, ".cache/gigishell/hypridle.conf"), "utf8"))
    let datos: unknown = null
    try { datos = JSON.parse(json ?? "") } catch { /* roto: valores por defecto */ }
    assert.deepEqual({ ...fabrica, ...derivado }, esperadas(normalizarInactividad(datos)), String(json))
  }
})
