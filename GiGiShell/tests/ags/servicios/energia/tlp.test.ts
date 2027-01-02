// El helper root de TLP: la orden exacta que se autoriza en sudoers, y que el modo y el perfil
// publicados sean lo que de verdad quedó puesto (no lo que se pidió).
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular, sistema } from "./_falsos.ts"
import * as Gio from "../../_procesos.ts"

const HELPER = "/usr/local/bin/gigishell-tlp-apply"
const ACTIVO = "/etc/gigishell/tlp/active"
const PERFIL = "/run/gigishell-tlp-perfil"
let bateria: { isPresent: boolean } | null = { isPresent: true }
const existentes = new Set([HELPER])
simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => existentes.has(r) } },
  "gi://Gio": { default: Gio },
  "./fuenteBateria": { leerDatosBateria: () => bateria ? { presente: bateria.isPresent } : null },
  ags: { createState },
})
sistema.programas.add("tlp")
let n = 0
async function cargar(anotado: { modo?: string; perfil?: string } = {}): Promise<any> {
  ficheros.clear(); Gio.procesos.vaciar()
  if (anotado.modo !== undefined) ficheros.set(ACTIVO, anotado.modo)
  if (anotado.perfil !== undefined) ficheros.set(PERFIL, anotado.perfil)
  return import(`../../../../ags/servicios/energia/tlp.ts?${++n}`)
}
const helper = () => Gio.procesos.argv().filter((a) => a[0] === "sudo")
const avisos = () => Gio.procesos.argv().filter((a) => a[0] === "notify-send")
beforeEach(() => { bateria = { isPresent: true }; existentes.add(HELPER); sistema.programas.add("tlp") })

test("solo se ofrece con tlp, el helper instalado y batería", async () => {
  assert.equal((await cargar()).tlpAvailable, true)
  for (const quitar of [() => sistema.programas.delete("tlp"), () => existentes.delete(HELPER),
    () => { bateria = { isPresent: false } }, () => { bateria = null }]) {
    sistema.programas.add("tlp"); existentes.add(HELPER); bateria = { isPresent: true }
    quitar()
    const m = await cargar()
    assert.equal(m.tlpAvailable, false)
    m.aplicarConfiguracionTlp("ahorro", () => {}); m.aplicarPerfilTlp("sav", () => {})
    assert.deepEqual(helper(), [])
  }
})

test("el estado inicial es lo anotado por el helper; sin anotación válida, la configuración es desconocida", async () => {
  const puesto = await cargar({ modo: "ahorro\n", perfil: "sav\n" })
  assert.deepEqual([puesto.tlpMode.get(), puesto.tlpPerfil.get()], ["ahorro", "sav"])
  const raro = await cargar({ modo: "otra", perfil: "turbo" })
  assert.deepEqual([raro.tlpMode.get(), raro.tlpPerfil.get()], [null, "auto"])
  const vacio = await cargar()
  assert.deepEqual([vacio.tlpMode.get(), vacio.tlpPerfil.get()], [null, "auto"])
})

test("cambiar de modo: sudo -n sin más argumentos, y no publica hasta que sale bien", async () => {
  const m = await cargar({ modo: "normal", perfil: "sav" })
  m.aplicarConfiguracionTlp("normal", () => {}) // ya está
  m.aplicarConfiguracionTlp("ahorro", () => {})
  m.aplicarConfiguracionTlp("ahorro", () => {}) // ocupado
  m.aplicarPerfilTlp("ac", () => {})
  assert.deepEqual(helper(), [["sudo", "-n", HELPER, "ahorro"]])
  assert.deepEqual([m.tlpBusy.get(), m.tlpMode.get()], [true, "normal"])
  const alLiberar: string[] = []
  m.tlpBusy.subscribe(() => alLiberar.push(`${m.tlpMode.get()}/${m.tlpPerfil.get()}`))
  ficheros.delete(PERFIL) // el `tlp start` del helper deshace el perfil
  Gio.procesos.ultimo().terminar()
  assert.deepEqual(alLiberar, ["ahorro/auto"], "quien espera al helper ya ve el estado nuevo")
  assert.deepEqual(avisos(), [])
})

test("si el helper falla, se relee la verdad y se avisa con el porqué", async () => {
  const m = await cargar({ modo: "normal" })
  m.aplicarConfiguracionTlp("ahorro", () => {})
  Gio.procesos.ultimo().terminar({ ok: false, stderr: "sudo: se requiere una contraseña\n" })
  assert.deepEqual([m.tlpBusy.get(), m.tlpMode.get()], [false, "normal"])
  const [aviso] = avisos()
  assert.ok(aviso.includes("string:x-gigishell-event:energia.perfil-tlp"))
  assert.match(aviso.at(-1)!, /se requiere una contraseña.*install\.sh --sin-paquetes/)
})

test("perfil: publica el puesto, y al fallar avisa a quien lo pidió", async () => {
  const m = await cargar()
  let fallos = 0
  m.aplicarPerfilTlp("sav", () => fallos++)
  assert.deepEqual(helper().at(-1), ["sudo", "-n", HELPER, "sav"])
  Gio.procesos.ultimo().terminar()
  assert.deepEqual([m.tlpPerfil.get(), fallos], ["sav", 0])
  m.aplicarPerfilTlp("ac", () => fallos++)
  Gio.procesos.ultimo().terminar({ ok: false })
  assert.deepEqual([m.tlpPerfil.get(), fallos, avisos().length], ["auto", 1, 1])
})

test("si sudo no se puede lanzar, no se queda ocupado", async () => {
  const m = await cargar({ modo: "normal" })
  Gio.procesos.fallaAlLanzar = (a) => a[0] === "sudo"
  m.aplicarConfiguracionTlp("ahorro", () => {})
  assert.deepEqual([m.tlpBusy.get(), m.tlpMode.get()], [false, "normal"])
  assert.equal(avisos().length, 1)
})

test("se puede instalar Normal si faltaba la anotación", async () => {
  const m = await cargar()
  const resultados: boolean[] = []
  m.aplicarConfiguracionTlp("normal", (ok: boolean) => resultados.push(ok))
  assert.deepEqual(helper().at(-1), ["sudo", "-n", HELPER, "normal"])
  assert.equal(m.tlpMode.get(), null)
  Gio.procesos.ultimo().terminar()
  assert.equal(m.tlpMode.get(), "normal")
  assert.deepEqual(resultados, [true])
})
