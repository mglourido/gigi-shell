import assert from "node:assert/strict"
import { test } from "node:test"
import { simular } from "../energia/_falsos.ts"
import { emisor } from "../../modulos/_dobles.ts"

const primero = emisor({ id: 1, isDefault: true, volume: 0.3, mute: false })
const segundo = emisor({ id: 2, isDefault: true, volume: 0.6, mute: false })
let salidas = [primero]
const audio = emisor({ defaultSpeaker: primero, get_speakers: () => salidas })

simular({
  "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
  "./presetsDispositivos.ts": { claveDispositivo: () => "prueba" },
})
const { alternarSilencioPredeterminado, observarEstadoAudioPredeterminado } =
  await import("../../../../ags/servicios/multimedia/estadoAudioPredeterminado.ts")

test("lee y silencia el altavoz vivo aunque WirePlumber conserve la referencia anterior", () => {
  const valores: Array<number | undefined> = []
  const cerrar = observarEstadoAudioPredeterminado("speaker", estado => valores.push(estado?.volumen))
  assert.deepEqual(valores, [0.3])
  salidas = [segundo]
  audio.avisar("notify::speakers")
  assert.deepEqual(valores, [0.3, 0.6])

  alternarSilencioPredeterminado("speaker")
  assert.equal(primero.mute, false)
  assert.equal(segundo.mute, true)

  salidas = []
  audio.avisar("notify::speakers")
  assert.equal(valores.at(-1), undefined)
  cerrar()
})
