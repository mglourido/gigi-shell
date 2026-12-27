import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, ficheros, simular, sistema } from "../energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/camara.json"
ficheros.set(RUTA, "{ roto")

// `v4l2-ctl` de mentira con su regla de verdad: un nombre desconocido y no escribe NINGUNO.
const aparato = new Map([["white_balance_automatic", 1], ["white_balance_temperature", 4600], ["brightness", 0]])
const aplicados: string[] = []
sistema.responder = (argv) => {
  const pares = argv.flatMap((a, i) => (argv[i - 1] === "--set-ctrl" ? [a.split("=")] : []))
  if (pares.length) {
    if (pares.some(([n]) => !aparato.has(n))) throw new Error("unknown control")
    for (const [n, v] of pares) { aparato.set(n, Number(v)); aplicados.push(n) }
    return ""
  }
  return [...aparato].map(([n, v]) =>
    `  ${n} 0x00980900 (int)    : min=0 max=9999 step=1 default=7 value=${v}`).join("\n")
}

const camara = { clave: "usb:1111:2222", nombre: "Camara de prueba", nodo: "/dev/video0", usb: true }
const [camaras] = createState([camara])
simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => ficheros.has(r) } },
  "ags": { createState },
  "ags/process": { execAsync },
  "./dispositivos.ts": { camaras, camaraPorClave: (c: string | null) => (c === camara.clave ? camara : null) },
})
const p = await import("../../../../ags/servicios/camara/persistencia.ts")
const { fijarControles, restablecerControles } = await import("../../../../ags/servicios/camara/controles.ts")
const escrito = () => JSON.parse(ficheros.get(RUTA)!)

test("un camara.json roto arranca vacío y no lanza ni un proceso", async () => {
  assert.deepEqual(p.estadoCamara.get().dispositivos, {})
  await p.restaurarTodas()
  assert.equal(ejecutados.length, 0)
})

test("recordar acumula por cámara y olvidar la borra del fichero", () => {
  p.recordarControl(camara, "brightness", 3)
  p.recordarControl(camara, "white_balance_temperature", 5200)
  p.fijarPreferida(camara.clave)
  assert.deepEqual(escrito().dispositivos[camara.clave],
    { nombre: "Camara de prueba", controles: { brightness: 3, white_balance_temperature: 5200 } })
  assert.equal(p.camaraPreferida(), camara)
  p.olvidarCamara(camara.clave)
  assert.deepEqual(escrito().dispositivos, {})
  assert.equal(escrito().preferida, camara.clave)
})

test("al restaurar, los automáticos se escriben antes que el manual al que gobiernan", async () => {
  p.recordarControl(camara, "white_balance_temperature", 5200)
  p.recordarControl(camara, "white_balance_automatic", 0)
  aplicados.length = 0
  await p.restaurarTodas()
  assert.deepEqual(aplicados, ["white_balance_automatic", "white_balance_temperature"])
})

test("un control guardado que el aparato ya no tiene no deja sin restaurar los demás", async () => {
  p.recordarControl(camara, "nombre_de_otro_kernel", 1)
  p.recordarControl(camara, "brightness", 42)
  const leidos = await p.restaurarControles(camara)
  assert.equal(aparato.get("brightness"), 42)
  assert.equal(leidos.find((c) => c.nombre === "brightness")?.valor, 42)
})

test("restablecer pone los valores de fábrica del aparato", async () => {
  const leidos = await restablecerControles(camara.nodo)
  assert.deepEqual(leidos.map((c) => c.valor), [7, 7, 7])
})

test("los controles automáticos se aplican primero, y un lote rechazado se dice", async () => {
  const antes = ejecutados.length
  assert.equal(await fijarControles("/dev/video0", {}), true)
  assert.equal(ejecutados.length, antes)
  assert.equal(await fijarControles("/dev/video0", { white_balance_temperature: 5200, white_balance_automatic: 0 }), true)
  assert.deepEqual(ejecutados.at(-1), ["v4l2-ctl", "-d", "/dev/video0",
    "--set-ctrl", "white_balance_automatic=0", "--set-ctrl", "white_balance_temperature=5200"])
  assert.equal(await fijarControles("/dev/video0", { inventado: 1 }), false)
})

test("los ajustes de una cámara sin nada guardado son un juego de controles vacío", () => {
  assert.deepEqual(p.ajustesDe("usb:9999:0000"), { controles: {} })
  p.recordarControl(camara, "brightness", 9)
  assert.equal(p.ajustesDe(camara.clave).controles.brightness, 9)
})

test("una entrada sin controles (fichero editado a mano) no rompe la reposición", async () => {
  for (const entrada of [null, {}, { nombre: "x", controles: null }]) {
    p.setEstadoCamara({ version: 1, preferida: null, dispositivos: { [camara.clave]: entrada as any } })
    assert.deepEqual(p.ajustesDe(camara.clave).controles, {})
    await p.restaurarTodas()
    await p.restaurarControles(camara)
  }
})
