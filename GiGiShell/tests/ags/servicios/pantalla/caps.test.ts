// Parseo de `modetest -c` y `edid-decode`: si cambian de formato, desaparecen ajustes sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { parseEdidHdr, parseModetestCaps } from "../../../../ags/servicios/pantalla/caps.ts"

const conector = (id: number, estado: string, nombre: string, bpcMax: number, vrr: number) => [
  `${id}\t${id - 1}\t${estado}\t${nombre}          \t600x340\t\t3\t${id - 1}`,
  "  modes:",
  "\tindex name refresh (Hz) hdisp hss hse htot vdisp vss vse vtot",
  "  props:",
  "\t1 EDID:",
  "\t\tflags: immutable blob",
  "\t\tvalue:",
  `\t${id + 3} max bpc:`,
  "\t\tflags: range",
  "\t\tvalues: 8 " + bpcMax,
  "\t\tvalue: 8",
  `\t${id + 5} vrr_capable:`,
  "\t\tflags: immutable range",
  "\t\tvalues: 0 1",
  `\t\tvalue: ${vrr}`,
].join("\n")

const salida = (...c: string[]) => `Connectors:\nid\tencoder\tstatus\t\tname\t\tsize (mm)\tmodes\tencoders\n${c.join("\n")}`

test("cada conector recibe su VRR y su profundidad máxima", () => {
  assert.deepEqual(parseModetestCaps(salida(
    conector(500, "connected", "DP-1", 12, 1),
    conector(510, "connected", "HDMI-A-1", 8, 0),
  )), { "DP-1": { vrr: true, bitdepth10: true }, "HDMI-A-1": { vrr: false, bitdepth10: false } })
})

test("un conector en estado «unknown» no sobrescribe las capacidades del anterior", () => {
  const caps = parseModetestCaps(salida(
    conector(500, "connected", "DP-1", 12, 1),
    conector(510, "unknown", "VGA-1", 8, 0),
  ))
  assert.deepEqual(caps["DP-1"], { vrr: true, bitdepth10: true })
  assert.deepEqual(caps["VGA-1"], { vrr: false, bitdepth10: false })
})

test("salida vacía o de error no inventa conectores", () => {
  assert.deepEqual(parseModetestCaps(""), {})
  assert.deepEqual(parseModetestCaps("failed to open device 'x'\n\t9 vrr_capable:\n\t\tvalue: 1"), {})
})

test("HDR solo para los conectores cuyo EDID lo anuncia", () => {
  assert.deepEqual([...parseEdidHdr(
    "HDR Static Metadata\n###EDID eDP-1\n###EDID DP-1\n    HDR Static Metadata Data Block:\n      SMPTE ST 2084\n###EDID HDMI-A-1\n",
  )], ["DP-1"])
})
