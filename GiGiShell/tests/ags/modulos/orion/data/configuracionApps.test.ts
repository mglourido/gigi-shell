import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { basename, join } from "node:path"
import { GLib, simular } from "../../../servicios/energia/_falsos.ts"

const archivos = new Set<string>()
let kitty: string | null = null
let globales = ["/global primero", "/global segundo"]
simular({
  "gi://GLib": { default: {
    ...GLib,
    FileTest: { IS_REGULAR: 1, IS_DIR: 2 },
    file_test: (ruta: string) => archivos.has(ruta),
    path_get_basename: basename,
    build_filenamev: (partes: string[]) => join(...partes),
    get_system_config_dirs: () => globales,
    getenv: () => kitty,
  } },
})
const { localizarConfiguracionApp } = await import("../../../../../ags/modulos/orion/data/configuracionApps.ts")

beforeEach(() => {
  archivos.clear()
  globales = ["/global primero", "/global segundo"]
  kitty = null
})

test("XDG del usuario gana y la búsqueda global mantiene el orden de directorios", () => {
  const localizar = () => localizarConfiguracionApp("editor --perfil", "org.ejemplo.Editor.desktop")
  archivos.add("/global segundo/editor")
  archivos.add("/global primero/org.ejemplo.Editor")
  archivos.add("/falso/config/Editor")
  assert.equal(localizar(), "/falso/config/Editor")
  archivos.delete("/falso/config/Editor")
  assert.equal(localizar(), "/global primero/org.ejemplo.Editor")
  archivos.delete("/global primero/org.ejemplo.Editor")
  assert.equal(localizar(), "/global segundo/editor")
})

test("usa los directorios configurados y descarta rutas relativas y envoltorios", () => {
  globales = ["relativo", "/otra base"]
  archivos.add("relativo/org.ejemplo.Editor")
  archivos.add("/etc/xdg/org.ejemplo.Editor")
  archivos.add("/falso/config/flatpak")
  const localizar = () => localizarConfiguracionApp("/usr/bin/flatpak run org.ejemplo.Editor", "org.ejemplo.Editor.desktop")
  assert.equal(localizar(), null)
  archivos.add("/otra base/org.ejemplo.Editor")
  assert.equal(localizar(), "/otra base/org.ejemplo.Editor")
})

test("abre el archivo nativo de Kitty y conserva la búsqueda de archivos heredados", () => {
  kitty = "/config Kitty"
  archivos.add("/config Kitty/kitty.conf")
  archivos.add("/falso/config/kitty")
  assert.equal(localizarConfiguracionApp("kitty", "kitty.desktop"), "/config Kitty/kitty.conf")
  archivos.add("/global segundo/dolphinrc")
  assert.equal(localizarConfiguracionApp("dolphin", "org.kde.dolphin.desktop"), "/global segundo/dolphinrc")
  archivos.add("/global primero/visor")
  archivos.add("/falso/casa/.visor")
  assert.equal(localizarConfiguracionApp("visor", "visor.desktop"), "/falso/casa/.visor")
  archivos.add("/falso/casa/.steam")
  assert.equal(localizarConfiguracionApp("steam %U", "steam.desktop"), "/falso/casa/.steam")
})
