// Qué LED se puede apagar. Los nombres y disparadores salen del kernel: apagar el que no toca
// esconde Bloq Mayús o la actividad de la red.
import { test } from "node:test"
import assert from "node:assert/strict"
import { esLedApagable, triggerActivo } from "../../../../../ags/servicios/energia/suspensionFalsa/ledsFiltro.ts"

test("lee el disparador activo del formato de sysfs, y aguanta basura", () => {
  assert.equal(triggerActivo("none usb-gadget [kbd-capslock] disk-activity\n"), "kbd-capslock")
  assert.equal(triggerActivo("[none] timer"), "none")
  assert.equal(triggerActivo(""), "")
  assert.equal(triggerActivo("sin corchetes"), "")
})

test("retroiluminación y adornos sí; estado de teclado y actividad de aparatos no", () => {
  assert.equal(esLedApagable("demo::kbd_backlight", "none"), true)
  assert.equal(esLedApagable("demo:rgb:logo", ""), true)
  for (const nombre of ["input3::capslock", "input3::numlock", "input3::scrolllock",
    "eth0::lan", "phy0::wlan", "demo::disk"]) {
    assert.equal(esLedApagable(nombre, "none"), false, nombre)
  }
  for (const trigger of ["kbd-capslock", "netdev", "mmc0", "disk-activity"]) {
    assert.equal(esLedApagable("demo::led", trigger), false, trigger)
  }
})
