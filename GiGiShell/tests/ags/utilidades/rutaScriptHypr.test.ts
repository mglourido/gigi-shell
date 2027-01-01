import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

let activo: string | null = null
simular({ "gi://GLib": { default: {
  getenv: (nombre: string) => nombre === "GIGISHELL_HYPR_DIR" ? activo : null,
  get_user_config_dir: () => "/config personal",
} } })
const { directorioHypr, rutaScriptHypr } = await import("../../../ags/utilidades/rutaScriptHypr.ts")

test("AGS usa la carpeta activa y recurre a la configuración XDG sin sesión", () => {
  assert.equal(directorioHypr(), "/config personal/hypr")
  assert.equal(rutaScriptHypr("hypridle.sh"), "/config personal/hypr/scripts/hypridle.sh")
  activo = "/otra ruta/de Hyprland/"
  assert.equal(directorioHypr(), "/otra ruta/de Hyprland")
  assert.equal(rutaScriptHypr("bloquear.sh"), "/otra ruta/de Hyprland/scripts/bloquear.sh")
  activo = "relativa"
  assert.equal(directorioHypr(), "/config personal/hypr")
})
