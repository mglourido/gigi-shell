// Cómo se llama y con qué icono se pinta un juego abierto.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

let entrada: { nombre?: string; icono: string | null } | null = null
simular({
  "gi://Gio": { default: {} },
  "../aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: () => entrada },
  "../aplicaciones/iconos": {
    esIconoUtilizable: (i: string) => i !== "roto",
    nombreBaseAplicacion: (c: string) => c.replace(/\.exe$/, ""),
    obtenerNombreIconoAplicacion: () => "icono-de-clase",
  },
})
const { describirJuego } = await import("../../../../ags/servicios/juegos/iconos.ts")

test("manda la entrada de escritorio si su icono sirve", () => {
  entrada = { nombre: "Juego Inventado", icono: "bueno" }
  assert.deepEqual(describirJuego({ class: "x", title: "otro" }),
    { nombre: "Juego Inventado", icono: "bueno", nombreIcono: null })
  entrada = { nombre: "Juego Inventado", icono: "roto" }
  assert.deepEqual(describirJuego({ class: "x" }),
    { nombre: "Juego Inventado", icono: null, nombreIcono: "icono-de-clase" })
})

test("sin entrada: título corto, Steam por su clase, o la clase embellecida", () => {
  entrada = null
  const nombre = (c: object | null) => describirJuego(c as any).nombre
  assert.equal(nombre({ class: "steam_app_42", title: " Aventura " }), "Aventura")
  assert.equal(nombre({ class: "steam_app_42", title: "x".repeat(41) }), "Juego de Steam")
  assert.equal(nombre({ class: "", initial_class: "steam_app_7" }), "Juego de Steam")
  assert.equal(nombre({ class: "super-mega_juego.exe" }), "Super Mega Juego")
  assert.equal(nombre(null), "Juego")
})
