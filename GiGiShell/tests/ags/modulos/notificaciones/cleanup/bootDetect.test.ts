import test from "node:test"
import assert from "node:assert/strict"
import { ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"

simular({ "gi://GLib": { default: GLib } })
const { isNewBoot } = await import("../../../../../ags/modulos/notificaciones/cleanup/bootDetect.ts")
const MARCA = "/falso/config/gigishell/notif-cleanup-state.json"

test("un arranque se reconoce una sola vez, aunque la marca esté rota o no haya /proc", () => {
  ficheros.set("/proc/stat", "btime 100\n")
  assert.deepEqual([isNewBoot(), isNewBoot()], [true, false])
  ficheros.set("/proc/stat", "btime 200\n")
  assert.equal(isNewBoot(), true)
  ficheros.set(MARCA, "{roto")
  assert.deepEqual([isNewBoot(), isNewBoot()], [true, false])
  ficheros.delete("/proc/stat")
  assert.equal(isNewBoot(), false) // sin saber si se ha reiniciado no se borra nada
})

test("una marca que solo dice null no lanza", () => {
  ficheros.set("/proc/stat", "btime 300\n")
  ficheros.set(MARCA, "null")
  assert.deepEqual([isNewBoot(), isNewBoot()], [true, false])
})
