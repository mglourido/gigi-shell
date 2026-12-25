import test from "node:test"
import assert from "node:assert/strict"
import {
  compararRutas, duracionAproximada, estadoEnArbol, leerHistorial, leerVivo, reloj, segundosRestantes, nombreAmenaza,
} from "../../../../ags/servicios/seguridad/antivirusDatos.ts"

const fila = { id: "f1", ruta: "/x", carpeta: false, inicio: 100, pausa: null, actual: null, hechos: 0, total: 1, tam: 100, bytesHechos: 0, tanda: null, estimado: 60 }

test("lo ilegible no rompe nada y una entrada mala no se lleva las demás", () => {
  assert.equal(leerVivo(""), null)
  assert.equal(leerVivo("[]"), null)
  assert.equal(leerVivo("{}"), null)
  assert.deepEqual(leerHistorial("null").amenazas, [])
  const h = leerHistorial(JSON.stringify({ sinAnalizar: [null, 3, {}, { ruta: "/a", motivo: "nuevo" }], amenazas: "x", ignorados: [{ ruta: "/b", rutaHex: "2f$(x)" }] }))
  assert.equal(h.sinAnalizar.length, 1)
  assert.equal(h.sinAnalizar[0]!.motivo, "error")
  assert.deepEqual(h.ignorados, [{ ruta: "/b" }])
  assert.equal(leerVivo(JSON.stringify({ pid: 1, forzados: [{ ...fila, pausa: "raro" }, {}] }))!.forzados.length, 1)
})
test("quién detectó la amenaza", () => {
  const sha256 = "a".repeat(64)
  const [vt, vieja, mala] = leerHistorial(JSON.stringify({ amenazas: [
    { id: "1", ruta: "/a", antivirus: "virustotal", detectan: 5, motores: 70, sha256 },
    { id: "2", ruta: "/b" }, { id: "3", ruta: "/c", antivirus: "virustotal", sha256: "x/../y" },
  ] })).amenazas
  assert.deepEqual([vt!.antivirus, vt!.detectan, vt!.motores, vt!.sha256], ["virustotal", 5, 70, sha256])
  assert.equal(vieja!.antivirus, "clamav")
  assert.equal(mala!.sha256, null)
  assert.equal(leerVivo('{"pid":1,"virustotal":"cupo"}')!.virustotal, "cupo")
  assert.equal(leerVivo('{"pid":1,"virustotal":"otro"}')!.virustotal, null)
})
test("orden por componentes, como en Rust", () => {
  assert.ok(compararRutas("/a/b", "/a-b") < 0)
  assert.ok(compararRutas("/a", "/a/b") < 0)
  assert.equal(compararRutas("/a", "/a"), 0)
})
test("árbol", () => {
  assert.equal(estadoEnArbol("/r/a", true, "/r/a/z"), "actual")
  assert.equal(estadoEnArbol("/r/a", true, "/r/a-b"), "hecho")
  assert.equal(estadoEnArbol("/r/ab", true, "/r/a/z"), "pendiente")
  assert.equal(estadoEnArbol("/r/a", false, null), "pendiente")
})
test("tiempo restante", () => {
  assert.equal(segundosRestantes(fila, 110), 50)
  assert.equal(segundosRestantes(fila, 200), null)
  assert.equal(segundosRestantes({ ...fila, estimado: null }, 110), null)
  assert.equal(segundosRestantes({ ...fila, tanda: { n: 3, de: 4 } }, 500), 30)
  assert.equal(segundosRestantes({ ...fila, bytesHechos: 25 }, 500), 45)
})
test("formatos", () => {
  assert.equal(reloj(14), "0:14"); assert.equal(reloj(3729), "1:02:09"); assert.equal(reloj(-3), "0:00")
  assert.equal(duracionAproximada(2), "5 s"); assert.equal(duracionAproximada(480), "8 min")
  assert.equal(duracionAproximada(7800), "2 h 10 min"); assert.equal(duracionAproximada(3590), "1 h")
})
test("tipos", () => {
  assert.equal(nombreAmenaza("Win.Trojan.Agent-1"), "Troyano (Win.Trojan.Agent-1)")
  assert.match(nombreAmenaza("Win.Trojan.CoinMiner-2"), /^Minero/)
  assert.match(nombreAmenaza("PUA.Win.Adware.X"), /^Programa no deseado/)
  assert.match(nombreAmenaza("Eicar-Test-Signature"), /^Archivo de prueba/)
  assert.equal(nombreAmenaza("Win.Foo.Bar"), "Win.Foo.Bar")
})
