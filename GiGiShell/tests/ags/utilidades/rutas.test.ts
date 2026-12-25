import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../servicios/energia/_falsos.ts"

simular({ "gi://GLib": { default: {
  ...GLib,
  file_read_link: () => "../falso/repo/ags",
  path_is_absolute: (r: string) => r.startsWith("/"),
  build_filenamev: (p: string[]) => p.join("/"),
  canonicalize_filename: (r: string) => new URL(r, "file:///").pathname,
} } })
const { RAIZ_REPO } = await import("../../../ags/utilidades/rutas.ts")

test("la raíz del repo sale del symlink de config/ags, también si es relativo", () => {
  assert.equal(RAIZ_REPO, "/falso/falso/repo")
})
