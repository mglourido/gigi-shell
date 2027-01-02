import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

let runtime: string | null = "/falso/run-xdg"
simular({ "gi://GLib": { default: {
  get_user_config_dir: () => "/falso/config",
  get_user_cache_dir: () => "/falso/cache",
  get_user_data_dir: () => "/falso/datos",
  get_user_runtime_dir: () => "/falso/run-glib",
  getenv: (nombre: string) => nombre === "XDG_RUNTIME_DIR" ? runtime : null,
} } })

const rutas = await import("../../../../ags/servicios/almacenamiento/rutas.ts")

test("centraliza las raíces XDG sin alterar rutas propias de cada subsistema", () => {
  assert.equal(rutas.rutaConfig("display.json"), "/falso/config/gigishell/display.json")
  assert.equal(rutas.rutaXdgConfig("xdg-terminals.list"), "/falso/config/xdg-terminals.list")
  assert.equal(rutas.rutaCache("gigishell/fondos.json"), "/falso/cache/gigishell/fondos.json")
  assert.equal(rutas.rutaDatos("orion/favorites.json"), "/falso/datos/orion/favorites.json")
  assert.equal(rutas.rutaRuntime("ags/spotify-token.json"), "/falso/run-xdg/ags/spotify-token.json")
  runtime = null
  assert.equal(rutas.rutaRuntime("ags/spotify-token.json"), "/falso/run-glib/ags/spotify-token.json")
})
