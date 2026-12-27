// `audioPresets.json` que solo dice null: se lee al importar el módulo, así que va en su propio fichero.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, execAsync, ficheros, GLib, simular } from "../energia/_falsos.ts"

ficheros.set("/falso/config/gigishell/audioPresets.json", "null")
simular({
  "gi://GLib": { default: GLib },
  "gi://AstalWp": { default: { get_default: () => ({ audio: {} }) } },
  ags: { createState },
  "ags/process": { execAsync },
})
const p = await import("../../../../ags/servicios/multimedia/presetsApps.ts")

test("sin presets, no null: la interfaz indexa el objeto", () => {
  assert.deepEqual(p.audioPresets.get(), {})
})
