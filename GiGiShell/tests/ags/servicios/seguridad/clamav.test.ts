import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { GLib, createState, simular } from "../energia/_falsos.ts"

const HELPER = "/usr/local/bin/gigishell-clamav-update"
const leer = (r: string) => readFileSync(new URL(`../../../../system/clamav/${r}`, import.meta.url), "utf8")
const lanzados: string[][] = []
let terminar: (() => void)[] = []
simular({
  "gi://GLib": { default: {
    ...GLib, find_program_in_path: () => "/falso/freshclam",
    // El helper «instalado» es el del repo.
    file_get_contents: () => [true, new TextEncoder().encode(leer("gigishell-clamav-update.sh"))],
  } },
  "gi://Gio": { default: {
    SubprocessFlags: { NONE: 0 }, FileQueryInfoFlags: { NONE: 0 },
    File: { new_for_path: (r: string) => ({ query_info: () => {
      if (r.endsWith("main.cvd")) return { get_attribute_uint64: () => 100 }
      if (r.endsWith("daily.cld")) return { get_attribute_uint64: () => 900 }
      throw new Error("no existe")
    } }) },
    Subprocess: { new: (argv: string[]) => {
      lanzados.push(argv)
      return {
        communicate_utf8_async: (_i: unknown, _c: unknown, cb: (p: unknown, r: unknown) => void) => {
          const p = { communicate_utf8_finish: () => [true, "inactive\n", ""], get_successful: () => true }
          terminar.push(() => cb(p, null))
        },
      }
    } },
  } },
  "ags": { createState },
  "../../modulos/ajustes/seguridad/preferencias": { clamavAutoUpdatePref: { get: () => false } },
})
const c = await import("../../../../ags/servicios/seguridad/clamav.ts")
const sudo = () => lanzados.filter((a) => a[0] === "sudo")

test("la fecha de las firmas es la de la base más reciente que haya", () => {
  assert.equal(c.clamavDbEpoch.get(), 900)
})

test("un helper cada vez, con sudo -n", () => {
  assert.equal(c.clamavPurgeDisponible, true)
  c.updateClamavDb()
  c.borrarFirmasClamav()
  assert.deepEqual(sudo(), [["sudo", "-n", HELPER, "update"]])
  terminar.shift()!()
  assert.equal(c.clamavBusy.get(), false)
  c.borrarFirmasClamav()
  assert.deepEqual(sudo().at(-1), ["sudo", "-n", HELPER, "purge"])
})

test("contrato con sudoers: cada verbo que se pide está autorizado y el helper lo conoce", () => {
  for (const verbo of ["update", "auto-off", "purge"]) {
    assert.match(leer("sudoers-gigishell-clamav"), new RegExp(`${HELPER} ${verbo}\\b`), verbo)
    assert.match(leer("gigishell-clamav-update.sh"), new RegExp(`^\\s*${verbo}\\)`, "m"), verbo)
  }
})

test("el estado sale de preguntar al sistema, y sin ClamAV o sin helper la tarjeta lo sabe", () => {
  assert.equal(c.clamavPresent, true)
  assert.equal(c.clamavHelperInstalled, true)
  c.refreshClamavState()
  assert.deepEqual(lanzados.at(-1), ["systemctl", "is-active", "clamav-freshclam.service"])
  terminar.pop()!()
  assert.equal(c.clamavServicioPeriodico.get(), false)
  c.notificarAntivirus("critical", "texto")
  const aviso = lanzados.at(-1)!
  assert.deepEqual([aviso[0], aviso.at(-1)], ["notify-send", "texto"])
  assert.ok(aviso.includes("string:x-gigishell-event:antivirus.estado"))
})
