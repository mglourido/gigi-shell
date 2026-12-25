// Qué ventana es un juego. Un falso positivo silencia notificaciones y retiene la luz nocturna;
// un falso negativo quita la pastilla y deja correr el mantenimiento en plena partida.
import { test } from "node:test"
import assert from "node:assert/strict"
import { esJuego } from "../../../../ags/servicios/juegos/deteccion.ts"

const juego = (clase: string, evidencia?: object, extra: object = {}) =>
  esJuego({ class: clase, title: "Ventana", ...extra }, evidencia)
const COMPLETA = { fullscreen: 2 }

test("la clase de Steam, gamescope, Wine, Proton o un .exe bastan", () => {
  for (const c of ["steam_app_1234", "gamescope", "wine", "steam_proton", "proton-ge", "Juego.exe"]) {
    assert.equal(juego(c), true, c)
  }
  // La clase inicial vale igual: un juego de Wine puede renombrarse al abrir.
  assert.equal(esJuego({ class: "ventana", initialClass: "steam_app_7", title: "x" }), true)
})

test("un lanzador no es el juego, aunque su .desktop diga Game", () => {
  for (const c of ["steam", "steamwebhelper", "net.lutris.Lutris", "heroic", "com.usebottles.bottles"]) {
    assert.equal(juego(c, { categories: ["game"] }, COMPLETA), false, c)
  }
})

test("un lanzador o utilidad corriendo bajo Wine (.exe) tampoco es un juego", () => {
  for (const c of ["winecfg.exe", "steam.exe", "steamwebhelper.exe"]) {
    assert.equal(juego(c, { exe: "/opt/wine/bin/wine-preloader" }, COMPLETA), false, c)
  }
})

test("las apps excluidas casan por nombre, no por subcadena", () => {
  for (const c of ["firefox", "org.mozilla.firefox", "discord", "st", "st-256color", "brave-browser", "mpv"]) {
    assert.equal(juego(c, undefined, COMPLETA), false, c)
  }
  // «st» (el terminal) va dentro de «counter-strike»: con includes() dejaba de ser juego.
  assert.equal(juego("counter-strike", undefined, COMPLETA), true)
})

test("un instalador de Proton tiene clase de juego pero no lo es", () => {
  const proton = { exe: "/h/.steam/compatibilitytools.d/proton/bin/wine-preloader" }
  for (const title of ["Setup", "Instalar Programa", "Programa - Setup", "Desinstalar: Programa"]) {
    assert.equal(juego("steam_proton", proton, { title }), false, title)
  }
  // Con el título aún sin llegar solo lo delata el comando.
  for (const cmdline of ["c:\\users\\x\\temp\\is-1\\a.tmp", "z:\\dl\\setup.exe", "unins000.exe"]) {
    assert.equal(juego("steam_proton", { ...proton, cmdline }, { title: "" }), false, cmdline)
  }
  assert.equal(juego("steam_proton", proton), true)
})

test("el menú emergente X11 de un juego no es un segundo juego", () => {
  const menu = { class: "steam_app_1", xwayland: true, floating: true, title: "", initialTitle: "" }
  assert.equal(esJuego(menu), false)
  assert.equal(esJuego({ ...menu, title: "Juego" }), true)
})

test("la ruta del proceso identifica el juego; un .exe suelto en el comando, no", () => {
  assert.equal(juego("app", { exe: "/disco/steamapps/common/x/bin" }), true)
  assert.equal(juego("app", { exe: "/opt/games/x/x" }), true)
  assert.equal(juego("app", { cmdline: "wrapper /disco/heroic/x/juego" }), true)
  assert.equal(juego("app", { cmdline: "editor /home/x/nota.exe" }), false)
})

test("las categorías del .desktop mandan sobre la pantalla completa", () => {
  assert.equal(juego("app", { categories: ["Game"] }), true)
  assert.equal(juego("app", { categories: ["network", "chat"] }, COMPLETA), false)
  assert.equal(juego("app", { categories: null }, COMPLETA), true)
})

test("solo la pantalla completa real (2) cuenta; maximizada (1) no", () => {
  assert.equal(juego("desconocida", undefined, { fullscreen: 1 }), false)
  assert.equal(juego("desconocida", undefined, COMPLETA), true)
  assert.equal(juego("desconocida"), false)
  assert.equal(esJuego({ class: "", title: "x", fullscreen: 2 }), false)
  assert.equal(esJuego(null), false)
})

test("la evidencia (/proc y .desktop) solo se recoge si la ventana sigue en duda", () => {
  let lecturas = 0
  const evidencia = () => { lecturas++; return {} }
  for (const c of ["firefox", "kitty", "steam"]) esJuego({ class: c, title: "x" }, evidencia)
  esJuego({ class: "a", title: "Setup" }, evidencia)
  assert.equal(lecturas, 0)
  esJuego({ class: "desconocida", title: "x" }, evidencia)
  assert.equal(lecturas, 1)
})
