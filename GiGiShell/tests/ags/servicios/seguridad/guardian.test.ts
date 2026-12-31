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

const reconectar = async () => { await g.refrescarEstado(); await turno() }

test("cada orden de Ajustes viaja por el socket con sus campos", async () => {
  await reconectar()
  assert.equal(g.conectado.get(), true)
  enviado.length = 0
  g.proteger("/falso/a")
  g.desproteger("/falso/a")
  g.fijarPermiso("/falso/a", "/usr/bin/cat", true, false, false)
  g.conceder("/falso/a", "/usr/bin/cat", "leer")
  g.fijarCategoria(null, "editores", "permitir")
  g.fijarCategoria("/falso/a", "editores", "silencio")
  assert.deepEqual(enviado, [
    { op: "proteger", ruta: "/falso/a" },
    { op: "desproteger", ruta: "/falso/a" },
    { op: "permiso", ruta: "/falso/a", programa: "/usr/bin/cat", leer: true, modificar: false, borrar: false },
    { op: "conceder", ruta: "/falso/a", programa: "/usr/bin/cat", operacion: "leer" },
    { op: "categoria", nombre: "editores", valor: "permitir" },
    { op: "categoria", ruta: "/falso/a", nombre: "editores", valor: "silencio" },
  ])
})

test("el historial llega a quien lo pidió, y los avisos de denegado y resumen se descartan", async () => {
  await reconectar()
  const recibido: unknown[] = []
  g.pedirHistorial("/falso/a", 5, (e) => recibido.push(e))
  assert.deepEqual(enviado.at(-1), { op: "historial", ruta: "/falso/a", limite: 5 })
  avisa({ ev: "historial", ruta: "/falso/a", entradas: [{ pid: 1 }] })
  avisa({ ev: "historial", ruta: "/falso/a", entradas: [] })
  assert.deepEqual(recibido, [[{ pid: 1 }]])

  avisa({ ev: "denegado", ruta: "/falso/a", programa: "x", operacion: "leer" })
  avisa({ ev: "resumen", denegados: [1, 2] })
  assert.equal(g.resumen.get(), 2)
  g.descartarDenegado(g.denegados.get()[0].clave)
  g.descartarResumen()
  assert.deepEqual([g.denegados.get(), g.resumen.get()], [[], 0])
})

test("el estado del servicio distingue no instalado, sin BPF, apagado y caído", async () => {
  const LSM = "/sys/kernel/security/lsm"
  const estados: string[] = []
  const mirar = async () => { await g.refrescarEstado(); estados.push(g.estadoServicio.get()) }
  const existe = GLib.file_test
  try {
    GLib.file_test = () => false
    await mirar()
    GLib.file_test = existe
    ficheros.set(LSM, "lockdown,yama")
    await mirar()
    ficheros.set(LSM, "lockdown,bpf")
    sistema.responder = () => "failed\n"
    await mirar()
    sistema.responder = () => "inactive\n"
    await mirar()
  } finally {
    GLib.file_test = existe
  }
  assert.deepEqual(estados, ["no-instalado", "sin-bpf", "caido", "apagado"])
  assert.equal(g.conectado.get(), false, "sin servicio no queda conexión")
})

test("encender, apagar y reiniciar van por pkexec (piden contraseña) y releen el estado", async () => {
  const ordenes: string[] = []
  sistema.responder = (argv) => { if (argv[0] === "pkexec") ordenes.push(argv.slice(1).join(" ")); return "inactive" }
  await g.activar(); await g.desactivar(); await g.reiniciar()
  assert.deepEqual(ordenes, ["enable --now", "disable --now", "restart"].map((a) => `systemctl ${a} gigishell-guardian.service`))
  sistema.responder = () => { throw new Error("pkexec salió con 126") }
  await g.activar()
  assert.equal(g.ultimoError.get(), null, "cancelar el diálogo no es un error que enseñar")
})

test("dar de baja una petición no entrega su respuesta al siguiente historial", async () => {
  sistema.responder = () => "active\n"
  await reconectar()
  const recibido: unknown[] = []
  const ruta = "/falso/a"
  g.pedirHistorial(ruta, 5, () => assert.fail("vista desmontada"))()
  g.pedirHistorial(ruta, 5, (e) => recibido.push(e))
  avisa({ ev: "historial", ruta, entradas: [{ pid: 1 }] })
  avisa({ ev: "historial", ruta, entradas: [{ pid: 2 }] })
  assert.deepEqual(recibido, [[{ pid: 2 }]])
})

test("un error de historial no consume la siguiente respuesta", () => {
  const ruta = "/falso/a"
  const recibido: unknown[] = []
  g.pedirHistorial(ruta, 5, () => assert.fail("petición fallida"))
  g.pedirHistorial(ruta, 5, (e) => recibido.push(e))
  avisa({ ev: "error", op: "historial", motivo: "falló la lectura" })
  avisa({ ev: "historial", ruta, entradas: [{ pid: 3 }] })
  assert.deepEqual(recibido, [[{ pid: 3 }]])
})
