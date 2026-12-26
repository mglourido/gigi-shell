import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { GLib, createState, execAsync, ficheros, simular, sistema, turno } from "../energia/_falsos.ts"

const fuente = (r: string) => readFileSync(new URL(`../../../../${r}`, import.meta.url), "utf8")
const enviado: any[] = []
let linea: (l: string | null) => void = () => {}
const conexion = {
  get_input_stream: () => null, close: () => {},
  get_output_stream: () => ({ write_all: (b: Uint8Array) => enviado.push(JSON.parse(new TextDecoder().decode(b))) }),
}
class Flujo {
  read_line_async(_p: unknown, _c: unknown, cb: (f: unknown, r: unknown) => void) {
    linea = (l) => { this.ultima = l; cb(null, null) }
  }
  ultima: string | null = null
  read_line_finish_utf8() { return [this.ultima] }
}
class Cliente {
  connect_async(_d: unknown, _c: unknown, cb: (a: unknown, b: unknown) => void) { cb(null, null) }
  connect_finish() { return conexion }
}
ficheros.set("/sys/kernel/security/lsm", "lockdown,bpf")
sistema.responder = () => "active\n"
simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: {
    Cancellable: class { cancel() {} }, SocketClient: Cliente, DataInputStream: Flujo,
    UnixSocketAddress: { new: () => null },
  } },
  "ags": { createState }, "ags/process": { execAsync },
  "../../estado/shell": { withPrivilegedPrompt: (fn: () => unknown) => fn() },
})
const g = await import("../../../../ags/servicios/seguridad/guardian.ts")
g.initGuardian()
await turno()
const avisa = (a: object) => linea(JSON.stringify(a))

test("intérpretes: con versión en el nombre, y la misma lista que el daemon", () => {
  for (const exe of ["/usr/bin/python3.14", "/usr/bin/lua5.4", "bash"]) assert.equal(g.esInterprete(exe), true, exe)
  for (const exe of ["/usr/bin/cat", "/usr/bin/shred", ""]) assert.equal(g.esInterprete(exe), false, exe)
  for (const exe of ["/usr/lib/electron43/electron", "/usr/bin/gawk", "/usr/bin/awk", "/usr/bin/busybox",
    "/usr/bin/python3.14t", "/usr/bin/tclsh8.6", "/usr/bin/wish8.6", "/usr/bin/guile3.0", "/usr/bin/wine64",
    "/usr/lib/wine/x86_64-unix/wine-preloader", "/usr/bin/pypy3.11"]) assert.equal(g.esInterprete(exe), true, exe)
  for (const exe of ["/usr/bin/wineserver", "/usr/bin/swish", "/usr/bin/electron-builder", "/usr/bin/nodet"])
    assert.equal(g.esInterprete(exe), false, exe)
  const rust = fuente("guardian/src/proceso.rs").match(/const INTERPRETES[^=]*=\s*&\[([\s\S]*?)\]/)![1]
  for (const [, nombre] of rust.matchAll(/"([^"]+)"/g)) assert.equal(g.esInterprete(nombre), true, nombre)
})

test("preguntas sin duplicar, respuesta por su id y líneas rotas sin cortar la lectura", () => {
  linea("esto no es json")
  avisa({ ev: "pregunta", id: 1, ruta: "/falso/a" })
  avisa({ ev: "pregunta", id: 1, ruta: "/falso/a" })
  avisa({ ev: "pregunta", id: 2, ruta: "/falso/b" })
  assert.deepEqual(g.preguntas.get().map((p) => p.id), [1, 2])
  avisa({ ev: "cerrar", id: 2 })
  g.responder(1, "denegar")
  assert.deepEqual(g.preguntas.get(), [])
  assert.deepEqual(enviado.at(-1), { op: "responder", id: 1, decision: "denegar" })
})

test("si el daemon cae, no quedan preguntas que ya no se pueden contestar", () => {
  avisa({ ev: "pregunta", id: 3, ruta: "/falso/a" })
  linea(null)
  assert.equal(g.conectado.get(), false)
  assert.deepEqual(g.preguntas.get(), [])
  assert.equal(g.proteger("/falso/a"), false)
})

const serpiente = (s: string) => s.replace(/(?<=.)[A-Z]/g, "_$&").toLowerCase()
const variantes = (enumerado: string) => {
  const cuerpo = fuente("guardian/src/protocolo.rs").match(new RegExp(`pub enum ${enumerado} \\{\\n([\\s\\S]*?)\\n\\}`))![1]
  return new Map([...cuerpo.matchAll(/^ {4}([A-Z]\w*)(.*(?:\n {8}.*)*)/gm)].map((m) => [serpiente(m[1]), m[2]]))
}

test("contrato con protocolo.rs: se atiende cada aviso y cada orden existe", () => {
  const ts = fuente("ags/servicios/seguridad/guardian.ts")
  const avisos = variantes("Aviso")
  assert.ok(avisos.size >= 9)
  for (const ev of avisos.keys()) assert.match(ts, new RegExp(`case "${ev}":`), ev)
  const ordenes = variantes("Orden")
  const enviadas = [...ts.matchAll(/\{ op: "(\w+)"([^}]*)\}/g)]
  assert.ok(enviadas.length >= 10)
  for (const [, op, campos] of enviadas) {
    assert.ok(ordenes.has(op), op)
    for (const campo of campos.split(",").map((c) => c.split(":")[0].trim()).filter(Boolean)) {
      assert.match(ordenes.get(op)!, new RegExp(`\\b${campo}:`), `${op}.${campo}`)
    }
  }
})
