// «Borrar caché del escáner»: un solo script a la vez y siempre un aviso con el resultado.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../energia/_falsos.ts"
import * as Gio from "../../_procesos.ts"

const avisos: [string, string][] = []
simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  ags: { createState },
  "./clamav": { notificarAntivirus: (u: string, t: string) => avisos.push([u, t]) },
})
const m = await import("../../../../ags/servicios/seguridad/cacheAntivirus.ts")
beforeEach(() => { Gio.procesos.vaciar(); avisos.length = 0 })

test("lanza el script una vez y libera el botón al acabar", () => {
  m.borrarCacheAntivirus(); m.borrarCacheAntivirus()
  assert.deepEqual(Gio.procesos.argv(), [["/falso/config/hypr/scripts/borrar-cache-antivirus.sh"]])
  assert.equal(m.cacheAntivirusOcupado.get(), true)
  Gio.procesos.ultimo().terminar()
  assert.equal(m.cacheAntivirusOcupado.get(), false)
  assert.deepEqual(avisos.map((a) => a[0]), ["normal"])
})

test("un fallo se avisa con las dos últimas líneas del error", () => {
  m.borrarCacheAntivirus()
  Gio.procesos.ultimo().terminar({ ok: false, stderr: "uno\ndos\ntres\n" })
  assert.equal(avisos[0][0], "critical")
  assert.match(avisos[0][1], /dos tres$/)
  assert.doesNotMatch(avisos[0][1], /uno/)
})

test("sin script no se queda ocupado", () => {
  Gio.procesos.fallaAlLanzar = true
  m.borrarCacheAntivirus()
  assert.deepEqual([m.cacheAntivirusOcupado.get(), avisos.map((a) => a[0])], [false, ["critical"]])
})
