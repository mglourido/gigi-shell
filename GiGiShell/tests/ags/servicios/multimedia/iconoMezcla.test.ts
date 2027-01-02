import assert from "node:assert/strict"
import test from "node:test"
import { iconoMezcla } from "../../../../ags/servicios/multimedia/iconoMezcla.ts"

test("el glifo del altavoz sigue mute y los tres tramos de volumen", () => {
  assert.equal(iconoMezcla(0.8, true, "speaker"), "󰝟")
  assert.equal(iconoMezcla(0, false, "speaker"), "󰝟")
  assert.equal(iconoMezcla(0.32, false, "speaker"), "󰕿")
  assert.equal(iconoMezcla(0.33, false, "speaker"), "󰖀")
  assert.equal(iconoMezcla(0.66, false, "speaker"), "󰕾")
})

test("el glifo del micrófono solo refleja el mute", () => {
  assert.equal(iconoMezcla(0, false, "mic"), "󰍬")
  assert.equal(iconoMezcla(2, true, "mic"), "󰍭")
})
