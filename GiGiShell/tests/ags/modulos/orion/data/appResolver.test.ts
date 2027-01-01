// El auto-sanado de favoritos reescribe favorites.json al arrancar: una mala sugerencia se queda.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, GLib, sistema } from "../../../servicios/energia/_falsos.ts"

let catalogo: { get_commandline: () => string | null; get_name: () => string }[] = []
const app = (name: string, commandline: string | null) =>
  ({ get_name: () => name, get_commandline: () => commandline })

/** Los `.desktop` instalados, por id: su `Exec` tal cual. */
const escritorio = new Map<string, string>()
simular({
  "gi://GLib": { default: GLib }, "../../../servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => catalogo },
  "gi://GioUnix": {
    default: { DesktopAppInfo: { new: (id: string) => {
      const exec = escritorio.get(id)
      return exec === undefined ? null : { get_commandline: () => exec }
    } } },
  },
})
const R = await import("../../../../../ags/modulos/orion/data/appResolver.ts")

const favorito = (exec: string) => ({ id: "x.desktop", name: "X", exec, iconName: "x" })
const resolver = (exec: string) => R.resolveExec(favorito(exec))

beforeEach(() => { sistema.programas.clear(); catalogo = [] })

test("si el binario sigue en el PATH no se toca; renombrado a -bin conserva los argumentos", () => {
  sistema.programas.add("editor").add("visor-bin")
  assert.deepEqual(resolver("editor --nuevo"), { exec: "editor --nuevo", changed: false, available: true })
  assert.deepEqual(resolver("visor --zoom 2"), { exec: "visor-bin --zoom 2", changed: true, available: true })
})

test("se busca en los .desktop y, sin candidato, el favorito queda intacto y no disponible", () => {
  catalogo = [app("Reproductor", "/usr/bin/reproductor-qt %U")]
  assert.equal(resolver("reproductor").exec, "reproductor-qt")
  assert.deepEqual(resolver("otracosa -x"), { exec: "otracosa -x", changed: false, available: false })
})

test("un favorito desinstalado nunca se convierte en `sh`, `env` o `flatpak`", () => {
  catalogo = [
    app("Guion", "sh -c 'algo'"), app("Con entorno", "/usr/bin/env A=1 algo"),
    app("Flameshot (Flatpak)", "/usr/bin/flatpak run org.ejemplo.Flameshot"), app("Sin Exec", null),
  ]
  for (const exec of ["flameshot gui", "envision", "flatpak-builder-gui"]) {
    assert.deepEqual(resolver(exec), { exec, changed: false, available: false }, exec)
  }
})

test("un .desktop sin Exec no tapa a un candidato peor puntuado", () => {
  catalogo = [app("Sin Exec", null), app("Mi estudio de dibujo", "dibujar")]
  assert.equal(resolver("estudio").exec, "dibujar")
})

test("validar la lista solo avisa de cambio si algo cambió, y no pierde entradas", () => {
  sistema.programas.add("lector-git")
  const r = R.validateFavorites([favorito("perdido-del-todo"), favorito("lector")])
  assert.deepEqual(r.list.map(a => a.exec), ["perdido-del-todo", "lector-git"])
  assert.equal(r.anyChanged, true)
  assert.equal(R.checkExecExists("flatpak run org.ejemplo.App"), true)
})

test("un favorito lanza el Exec de su .desktop, y lo guardado solo si ya no lo hay", () => {
  escritorio.set("x.desktop", "/usr/bin/flatpak run --file-forwarding org.ejemplo.App --nuevo %U")
  assert.equal(R.comandoDeFavorito(favorito("flatpak")), "/usr/bin/flatpak run --file-forwarding org.ejemplo.App --nuevo")
  escritorio.clear()
  assert.equal(R.comandoDeFavorito(favorito("visor --x")), "visor --x")
})

test("una ruta entre comillas con espacios es un solo programa", () => {
  const exec = '"/opt/Mi App/mi-app" --x'
  assert.equal(R.extractBin(exec), "mi-app")
  sistema.programas.add("/opt/Mi App/mi-app")
  assert.equal(R.checkExecExists(exec), true)
  assert.deepEqual(resolver(exec), { exec, changed: false, available: true })
  // Al sanarlo se cambia la palabra entera, no lo que haya hasta el primer espacio.
  sistema.programas.add("otra-bin")
  assert.equal(resolver('"/opt/Otra App/otra" --x').exec, "otra-bin --x")
})

test("la config se busca por el programa, nunca por el envoltorio", () => {
  assert.deepEqual(R.rutasDeConfig("/usr/bin/flatpak", "org.ejemplo.App.desktop", "/casa", "/config-xdg"), ["/config-xdg/App"])
  assert.deepEqual(R.rutasDeConfig("/usr/lib/nav/nav", "org.ejemplo.Nav.desktop", "/casa", "/config-xdg"),
    ["/config-xdg/nav", "/config-xdg/Nav", "/casa/.nav"])
})
