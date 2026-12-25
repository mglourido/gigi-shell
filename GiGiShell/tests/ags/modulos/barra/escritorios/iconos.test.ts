// Qué icono pinta cada ventana: glifo configurado, icono original, nombre del tema, mando de juego
// y, al final, el genérico. El rótulo se calcula solo al pedirlo.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

let lecturasDescripcion = 0
const original = { to_string: () => "ruta-original" }
simular({
  "../../../servicios/aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: () => { lecturasDescripcion++; return null } },
  "../../../servicios/aplicaciones/glifos": { obtenerGlifoAplicacion: (c: string) => (c === "con-glifo" ? "G" : null) },
  "../../../servicios/aplicaciones/iconos": {
    obtenerIconoOriginalAplicacion: (c: any) => (c.class === "con-original" ? original : null),
    obtenerNombreIconoAplicacion: (c: any) => (c.class === "en-tema" ? "en-tema" : null),
    obtenerIconoGenericoAplicacion: () => "generico",
  },
  "../../../servicios/juegos/evidencia": { esClienteJuego: (c: any) => c.class === "juego" },
  "../../../servicios/juegos/iconos": { describirJuego: () => ({ nombre: "Mi juego" }), GLIFO_JUEGO: "J" },
})
const { obtenerIconosClientesEscritorio: iconos } = await import("../../../../../ags/modulos/barra/escritorios/iconos.ts")

test("prioridad de iconos y ventanas sin clase fuera", () => {
  const r = iconos(["con-glifo", "con-original", "en-tema", "juego", "otra", ""].map((c, i) => ({ address: `${i}`, class: c, floating: i === 0 })))
  assert.deepEqual(r.map((x) => [x.icono, x.esGlifo]),
    [["G", true], ["ruta-original", false], ["en-tema", false], ["J", true], ["generico", false]])
  assert.deepEqual(r.map((x) => x.flotante), [true, false, false, false, false])
})

test("el rótulo no se calcula hasta que se pide", () => {
  lecturasDescripcion = 0
  const [icono] = iconos([{ address: "1", class: "juego", title: "Partida" }])
  assert.equal(lecturasDescripcion, 0)
  assert.equal(icono.descripcion(), "Mi juego\nPartida")
})
