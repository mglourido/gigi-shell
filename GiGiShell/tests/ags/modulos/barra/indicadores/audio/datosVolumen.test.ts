// Icono de volumen de la barra, con las descripciones que dan ALSA y Bluetooth.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  auricularSilenciado, esAuricular, ICONO_AURICULARES, iconoVolumen,
} from "../../../../../../ags/modulos/barra/indicadores/audio/datosVolumen.ts"

const salida = (extra: object = {}) => ({
  icon: "audio-card-analog-pci", name: null, description: "Audio Interno Estéreo analógico",
  route: null, mute: false, volume: 0.6, ...extra,
})

test("los cascos se detectan por la ruta activa (cable) o por el icono (Bluetooth)", () => {
  assert.equal(esAuricular(salida()), false)
  assert.equal(esAuricular(salida({ route: { name: "analog-output-headphones" } })), true)
  assert.equal(esAuricular(salida({ route: { description: "Auriculares" } })), true)
  assert.equal(esAuricular(salida({ icon: "audio-headset-bluetooth" })), true)
  assert.equal(esAuricular(null), false)
})

test("el icono sigue al nivel, al silencio y a la falta de salida", () => {
  const iconos = [0.1, 0.3, 0.6, 1.5].map((volume) => iconoVolumen(salida({ volume })))
  assert.equal(new Set(iconos).size, 3)
  assert.equal(iconoVolumen(salida({ mute: true })), iconoVolumen(null))
  assert.equal(iconoVolumen(salida({ volume: 0 })), iconoVolumen(null))
  const cascos = salida({ icon: "audio-headphones", mute: true })
  assert.equal(iconoVolumen(cascos), ICONO_AURICULARES)
  assert.equal(auricularSilenciado(cascos), true)
  assert.equal(auricularSilenciado(salida({ mute: true })), false)
})
