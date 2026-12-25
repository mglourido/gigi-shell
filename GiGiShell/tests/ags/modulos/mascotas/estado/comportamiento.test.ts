import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { agarrar, avanzar, estadoInicial, estaColgado, pulsar, pulsarDoble, soltar } from "../../../../../ags/modulos/mascotas/estado/comportamiento.ts"
const d = JSON.parse(readFileSync(new URL("../../../../../ags/modulos/mascotas/assets/lagarto.json", import.meta.url), "utf8")).gestos
const ent = { minX: 10, maxX: 1900, celda: 1.6 }
function semilla(n: number) { return () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 2 ** 32 } }
function hasta(e: any, ok: () => boolean, tope = 60000, en = ent) {
  let ms = 0; const az = semilla(3)
  while (!ok()) { ms += avanzar(e, d, en, az); assert.ok(ms < tope, `atascado en ${e.gesto}`) }
  return ms
}
test("24 h simuladas: siempre dentro de la franja, hace de todo y nunca se atasca", () => {
  const az = semilla(1), e = estadoInicial(ent, az), t: Record<string, number> = {}
  let ms = 0, n = 0, xAnt = e.x, quietoEnX = 0, maxQuieto = 0
  while (ms < 864e5) {
    const dt = avanzar(e, d, ent, az); ms += dt; n++
    assert.ok(dt > 0 && e.x >= ent.minX && e.x <= ent.maxX && e.fotograma < d[e.gesto].length)
    t[e.gesto] = (t[e.gesto] ?? 0) + dt
    quietoEnX = e.x === xAnt ? quietoEnX + dt : 0; xAnt = e.x; maxQuieto = Math.max(maxQuieto, quietoEnX)
  }
  assert.equal(Object.keys(t).length, Object.keys(d).length - 3) // arrastrado, agachado y tiembla, solo con el ratón
  console.log("fotogramas/s", (n / ms * 1000).toFixed(2), "sin desplazarse máx s", (maxQuieto / 1000).toFixed(0),
    Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v / ms * 100).toFixed(1) + "%"])))
})
test("clic: cada cuelgue es distinto, corto y termina solo; otro clic lo recoge y descansa", () => {
  const az = semilla(4), medias: Record<number, number> = {}, durs: number[] = []; let falla = 0, doble = 0
  for (let k = 0; k < 5000; k++) {
    const e = estadoInicial(ent, az); pulsar(e, ent, az); assert.equal(e.gesto, "bajar")
    const seq = [e.gesto, ...e.pendientes]
    const n = seq.reduce((a, g) => a + (g === "manotea" ? 2 : g === "medioManoteo" ? 1 : 0), 0)
    medias[n] = (medias[n] ?? 0) + 1
    const f = seq.filter((g) => g === "resbala").length; assert.ok(f <= 2 && seq.at(-2) === "subir"); if (f) falla++; if (f === 2) doble++
    let ms = 0; while (estaColgado(e.gesto)) { ms += d[e.gesto][e.fotograma]; avanzar(e, d, ent, az) }
    assert.equal(e.gesto, "quieto"); durs.push(ms)
  }
  console.log("fallan %", (falla / 50).toFixed(1), "dos veces %", (doble / 50).toFixed(1)); assert.ok(falla > 900 && falla < 1300)
  durs.sort((a, b) => a - b)
  console.log("vueltas %", Object.fromEntries(Object.entries(medias).map(([m, c]) => [String(+m / 2) + "v", Math.round(c / 50)])),
    "ms min/mediana/max", durs[0], durs[2500], durs.at(-1))
  assert.ok(durs[0] < 1500 && durs[2500] > 3000 && durs.at(-1)! < 16000)
  const e = estadoInicial(ent, az); pulsar(e, ent, az); pulsar(e, ent, az); assert.ok(["subir", "resbala"].includes(e.gesto))
  hasta(e, () => e.gesto === "quieto"); assert.ok(hasta(e, () => e.gesto !== "quieto") > 2000)
})
test("franja sin sitio: no anda ni lanza la lengua", () => {
  const en = { minX: 50, maxX: 50, celda: 1.6 }, az = semilla(5), e = estadoInicial(en, az)
  for (let i = 0; i < 20000; i++) { avanzar(e, d, en, az); assert.ok(!["andar", "arranca", "correr", "frena", "lengua"].includes(e.gesto)); assert.equal(e.x, 50) }
})
test("arrastrarlo sin estar colgado: patalea hasta soltarlo", () => {
  for (const g of Object.keys(d).filter((g) => !["bajar", "manotea", "medioManoteo", "colgado", "resbala"].includes(g))) {
    const e = { ...estadoInicial(ent, semilla(7)), gesto: g as any }, x = e.x
    agarrar(e)
    for (let i = 0; i < 500; i++) { assert.equal(e.gesto, "arrastrado"); avanzar(e, d, ent); assert.equal(e.x, x) }
    soltar(e); assert.equal(e.gesto, "quieto"); assert.equal(e.ritmo, 1)
    hasta(e, () => e.gesto === "andar" || e.gesto === "arranca", 3e6)
  }
})
test("arrastrarlo colgado: sigue colgado, manotea a ratos y al soltarlo se recoge enseguida", () => {
  const az = semilla(9)
  for (const g of ["bajar", "manotea", "medioManoteo", "colgado", "resbala"]) {
    const e = { ...estadoInicial(ent, az), gesto: g as any }
    const t: Record<string, number> = {}
    agarrar(e, az)
    for (let ms = 0; ms < 3e5;) { const dt = avanzar(e, d, ent, az); ms += dt; t[e.gesto] = (t[e.gesto] ?? 0) + dt; assert.ok(["bajar", "resbala", "manotea", "colgado"].includes(e.gesto)) }
    const p = t.manotea / (t.manotea + t.colgado); console.log(g, "manoteando", p.toFixed(2)); assert.ok(p > 0.2 && p < 0.5)
    soltar(e); assert.ok(estaColgado(e.gesto)); let c = 0; while (estaColgado(e.gesto)) { c += d[e.gesto][e.fotograma]; avanzar(e, d, ent, az) }
    assert.ok(c < 16000, `colgado ${c} ms tras soltarlo`); assert.equal(e.gesto, "quieto"); hasta(e, () => e.gesto !== "quieto")
  }
})
test("quieto: pausado casi siempre, a veces rápido, y rápido siempre al descolgarse", () => {
  const az = semilla(11), e = estadoInicial(ent, az); let ant = e.gesto, f = 1; const r: number[] = []
  for (let i = 0; i < 200000; i++) {
    avanzar(e, d, ent, az)
    if (e.gesto === "quieto" && e.fotograma === 0 && f !== 0) ant === "subir" ? assert.equal(e.ritmo, 1) : r.push(e.ritmo)
    ant = e.gesto; f = e.fotograma
  }
  const rapidos = r.filter((x) => x === 1).length / r.length
  console.log("rápidos", rapidos.toFixed(2)); assert.ok(rapidos > 0.15 && rapidos < 0.25)
})

test("carreras: cortas y largas, siempre arrancan y frenan, sin chocar con el borde", () => {
  const az = semilla(21), e = estadoInicial(ent, az), dist: number[] = []; let ms = 0, x0 = 0, ant = e.gesto
  while (ms < 2 * 864e5) {
    ms += avanzar(e, d, ent, az)
    if (e.gesto === "arranca" && ant !== "arranca") x0 = e.x
    if (ant === "arranca" && e.gesto !== "arranca") assert.equal(e.gesto, "correr")
    if (ant === "correr" && e.gesto !== "correr") assert.equal(e.gesto, "frena")
    if (ant === "frena" && e.gesto !== "frena") { dist.push(Math.abs(e.x - x0)) }
    ant = e.gesto
  }
  dist.sort((a, b) => a - b)
  console.log("carreras/h", (dist.length / 48).toFixed(1), "px min/mediana/max", dist[0].toFixed(0), dist[dist.length >> 1].toFixed(0), dist.at(-1)!.toFixed(0))
  assert.ok(dist[0] < 120 && dist.at(-1)! > 700)
})

test("susto: nunca en los dos primeros cuelgues seguidos, luego variable; espaciados, nunca", () => {
  const az = semilla(31), cuando: Record<number, number> = {}, tipo: Record<string, number> = {}
  for (let k = 0; k < 4000; k++) {
    const e = { ...estadoInicial(ent, az), x: az() * 1890 + 10 }
    for (let n = 1; ; n++) {
      assert.ok(n < 40); pulsar(e, ent, az)
      if (e.gesto !== "bajar") {
        const s = [e.gesto, ...e.pendientes], corre = s.includes("correr"), t = s.includes("tiembla")
        const c = corre && t ? "ambas" : corre ? "huye" : "se agacha"
        cuando[n] = (cuando[n] ?? 0) + 1; tipo[c] = (tipo[c] ?? 0) + 1
        hasta(e, () => e.gesto === "quieto"); break
      }
      hasta(e, () => !estaColgado(e.gesto))
    }
  }
  assert.ok(!cuando[1] && !cuando[2]); console.log("susto en el cuelgue nº", JSON.stringify(cuando), JSON.stringify(tipo))
  const e = estadoInicial(ent, az)
  for (let i = 0; i < 300; i++) { e.gesto = "quieto"; pulsar(e, ent, az); assert.equal(e.gesto, "bajar"); for (let ms = 0; ms < 20000;) ms += avanzar(e, d, ent, az) }
})
test("doble clic: se agacha un rato desde cualquier gesto y se levanta", () => {
  const agachado: number[] = []
  for (let v = 0; v < 200; v++) for (const g of Object.keys(d).filter((g) => g !== "arrastrado")) {
    const e = { ...estadoInicial(ent, semilla(2)), gesto: g as any }; pulsarDoble(e)
    if (["agacharse", "duerme", "agachado", "tiembla"].includes(g)) { assert.deepEqual([e.gesto, ...e.pendientes], ["agacharse", "quieto"]); continue }
    hasta(e, () => e.gesto === "agachado", 1500); let ms = 0; while (e.gesto !== "quieto") { ms += d[e.gesto][e.fotograma]; avanzar(e, d, ent) }
    agachado.push(ms); assert.ok(ms > 3500 && ms < 9000, `${g} ${ms}`)
  }
  console.log("agachado ms", Math.min(...agachado), Math.max(...agachado))
})

test("asustado: ni clic ni doble clic lo sacan; arrastrarlo sí, y puede seguir asustado", () => {
  const az = semilla(41); let sigue = 0, total = 0
  for (let k = 0; k < 3000; k++) {
    const e = estadoInicial(ent, az)
    while (!e.asustado) { e.gesto = "quieto"; e.agobio = 5; pulsar(e, ent, az) }
    for (let i = 0; e.asustado && i < 1e4; i++) {
      const antes = JSON.stringify(e); pulsar(e, ent, az); pulsarDoble(e, az); assert.equal(JSON.stringify(e), antes)
      avanzar(e, d, ent, az)
    }
    assert.equal(e.gesto, "quieto"); assert.equal(e.asustado, false)
    e.agobio = 9; pulsar(e, ent, az); if (!e.asustado) continue
    agarrar(e, az); assert.equal(e.gesto, "arrastrado"); for (let i = 0; i < 40; i++) avanzar(e, d, ent, az)
    soltar(e, az); total++
    if (e.asustado) { sigue++; assert.equal(e.gesto, "agacharse"); assert.ok(e.pendientes.includes("tiembla")) } else assert.equal(e.gesto, "quieto")
    hasta(e, () => e.gesto === "quieto", 16000); assert.equal(e.asustado, false)
  }
  console.log("sigue asustado al soltarlo", (sigue / total).toFixed(2))
})
