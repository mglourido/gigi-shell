import { test } from "node:test"
import assert from "node:assert/strict"
import {
  esAppProhibida, nombreCasaConScope, nombreDeScope, nombresDeScopes, scopesACongelar,
} from "../../../../../ags/servicios/energia/suspensionFalsa/scopesApps.ts"

// Forma de `systemctl --user list-units --type=scope --no-legend --plain`.
const SALIDA = `app-discord-17743.scope                      loaded active running Discord
app-org.chromium.Chromium-4948.scope         loaded active running Chromium
app-org.chromium.Chromium-5120.scope         loaded active running Chromium
app-mi\\x2dapp-900.scope                      loaded active running Mi app
app-flatpak-org.telegram.desktop-12.scope    loaded active running Telegram
app-com.bitwarden.desktop-13.scope           loaded active running Bitwarden
app-pipewire-14.scope                        loaded active running PipeWire
init.scope                                   loaded active running System
session-2.scope                              loaded active running Session 2
`

test("solo salen los scopes de app, sin pid, desescapados y sin repetir", () => {
  assert.deepEqual(nombresDeScopes(SALIDA), [
    "com.bitwarden.desktop", "discord", "flatpak-org.telegram.desktop", "mi-app",
    "org.chromium.Chromium", "pipewire",
  ])
  assert.equal(nombreDeScope("foo.service"), null)
  assert.equal(nombreDeScope("app-sinpid.scope"), null)
  assert.deepEqual(nombresDeScopes(""), [])
})

test("se congelan TODOS los scopes de una app, nunca los prohibidos aunque estén en la lista", () => {
  assert.deepEqual(scopesACongelar(SALIDA, ["chromium", "pipewire"]), [
    "app-org.chromium.Chromium-4948.scope", "app-org.chromium.Chromium-5120.scope",
  ])
  assert.deepEqual(scopesACongelar(SALIDA, []), [])
})

test("el nombre corto casa con el id largo, pero nunca por subcadena", () => {
  assert.equal(nombreCasaConScope("chromium", "org.chromium.Chromium"), true)
  assert.equal(nombreCasaConScope("org.chromium.Chromium", "chromium"), true)
  assert.equal(nombreCasaConScope("st", "counter-strike"), false)
  // El lanzador antepone su nombre al scope (`app-gnome-<id>-<pid>.scope`).
  assert.equal(nombreCasaConScope("org.telegram.desktop", "gnome-org.telegram.desktop"), true)
  assert.equal(nombreCasaConScope("", "discord"), false)
})

test("dos ids largos que solo comparten el último tramo son apps distintas", () => {
  assert.equal(nombreCasaConScope("org.telegram.desktop", "com.bitwarden.desktop"), false)
  assert.deepEqual(scopesACongelar(SALIDA, ["flatpak-org.telegram.desktop"]),
    ["app-flatpak-org.telegram.desktop-12.scope"])
  assert.deepEqual(scopesACongelar(SALIDA, ["org.telegram.desktop"]),
    ["app-flatpak-org.telegram.desktop-12.scope"])
})

test("lo que colgaría la sesión está prohibido, también como id largo", () => {
  for (const n of ["ags", "Hyprland", "org.freedesktop.dbus", "xdg-desktop-portal", "  "]) {
    assert.equal(esAppProhibida(n), true, n)
  }
  assert.equal(esAppProhibida("discord"), false)
})
