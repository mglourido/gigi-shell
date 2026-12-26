// Las órdenes del antivirus llevan rutas de ficheros descargados: se ejecutan aquí de verdad
// (con un eventd falso) para comprobar que llegan byte a byte.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { GLib, consolaAislada, createState, ejecutados, execAsync, ficheros, simular } from "../energia/_falsos.ts"

const c = consolaAislada(["bash"])
after(c.borrar)
c.escribir(".local/bin/gigishell-eventd", `#!/bin/sh\nfor a in "$@"; do printf '%s\\0' "$a"; done\n`)
chmodSync(join(c.casa, ".local/bin/gigishell-eventd"), 0o755)

const vigilados = new Map<string, (archivo: string) => void>()
let cancelados = 0
const limpiezas: (() => void)[] = []
simular({
  "gi://GLib": { default: { ...GLib, get_home_dir: () => c.casa, get_user_runtime_dir: () => c.casa,
    path_get_basename: (r: string) => r.slice(r.lastIndexOf("/") + 1),
    file_test: (r: string) => r === `/proc/${process.pid}`,
  } },
  "gi://Gio": { default: {
    FileMonitorFlags: { NONE: 0 },
    File: { new_for_path: (dir: string) => ({ monitor_directory: () => ({
      connect: (_s: string, fn: (m: unknown, a: unknown, b: unknown) => void) =>
        vigilados.set(dir, (nombre) => fn(null, { get_basename: () => nombre }, null)),
      cancel: () => cancelados++,
    }) }) },
  } },
  "ags": { createState, onCleanup: (fn: () => void) => limpiezas.push(fn) }, "ags/process": { execAsync },
})
const av = await import("../../../../ags/servicios/seguridad/antivirus.ts")

const correr = () => {
  const [programa, ...args] = ejecutados.at(-1)!
  const salida = execFileSync(programa, args, { env: { PATH: join(c.casa, "bin") } })
  return salida.toString("latin1").split("\0").slice(0, -1)
}

test("una ruta normal va como argumento, sin shell de por medio", async () => {
  await av.ignorarAnalisis({ ruta: "/falso/$(id) 'x'" })
  assert.equal(ejecutados.at(-1)![0], join(c.casa, ".local/bin/gigishell-eventd"))
  assert.deepEqual(correr(), ["--pedir", "ignorar-analisis", "/falso/$(id) 'x'"])
})

test("una ruta que no es UTF-8, con % o salto de línea final, llega exacta", async () => {
  const bytes = Buffer.concat([Buffer.from("/falso/a %s \\n $(id) "), Buffer.from([0xff]), Buffer.from("\n")])
  await av.atenderAnalisis({ ruta: "no sirve", rutaHex: bytes.toString("hex") })
  assert.deepEqual(correr(), ["--pedir", "atender-analisis", bytes.toString("latin1")])
})

test("contrato con eventd: cada orden que se pide existe", () => {
  const rust = readFileSync(new URL("../../../../eventd/src/cola.rs", import.meta.url), "utf8")
  const ts = readFileSync(new URL("../../../../ags/servicios/seguridad/antivirus.ts", import.meta.url), "utf8")
  const ordenes = [...ts.matchAll(/pedir\("([a-z-]+)"/g)].map((m) => m[1])
  assert.ok(ordenes.length >= 5)
  for (const o of ordenes) assert.ok(rust.includes(`"${o}"`), o)
})

test("una orden que falla queda marcada como rechazada", async () => {
  const { sistema } = await import("../energia/_falsos.ts")
  sistema.responder = () => { throw new Error("sin monitor") }
  assert.equal(await av.cancelarAnalisis("1"), false)
  assert.equal(av.ordenRechazada.get(), true)
})

test("el informe se abre por la huella, y las amenazas se ignoran o atienden por su id", async () => {
  const { sistema } = await import("../energia/_falsos.ts")
  sistema.responder = () => ""
  await av.verInforme("a".repeat(64))
  assert.deepEqual(ejecutados.at(-1), ["xdg-open", `https://www.virustotal.com/gui/file/${"a".repeat(64)}`])
  await av.ignorarAmenaza("z1")
  assert.deepEqual(correr(), ["--pedir", "ignorar-amenaza", "z1"])
  await av.atenderAmenaza("z2")
  assert.deepEqual(correr(), ["--pedir", "atender-amenaza", "z2"])
  assert.equal(av.ordenRechazada.get(), false)
})

test("la vista sigue los dos ficheros de eventd y deja de vigilar al cerrarse la última", () => {
  const vivo = `${c.casa}/gigishell-antivirus.json`, historial = "/falso/config/gigishell/antivirus.json"
  ficheros.set(vivo, JSON.stringify({ pid: process.pid, forzados: [], automaticos: [], totalAutomaticos: 3 }))
  ficheros.set(historial, JSON.stringify({ ignorados: [{ ruta: "/falso/x" }] }))
  av.observarAntivirus()
  av.observarAntivirus()
  assert.equal(vigilados.size, 2)
  assert.equal(av.vivo.get()!.totalAutomaticos, 3)
  assert.deepEqual(av.historial.get().ignorados, [{ ruta: "/falso/x" }])

  ficheros.set(historial, JSON.stringify({ ignorados: [] }))
  vigilados.get("/falso/config/gigishell")!("otro.json")
  assert.equal(av.historial.get().ignorados.length, 1, "otro fichero de la carpeta no hace releer")
  vigilados.get("/falso/config/gigishell")!("antivirus.json")
  assert.deepEqual(av.historial.get().ignorados, [])

  // Un monitor muerto deja su último estado en disco: no es verdad.
  ficheros.set(vivo, JSON.stringify({ pid: 999999999, forzados: [], automaticos: [] }))
  vigilados.get(c.casa)!("gigishell-antivirus.json")
  assert.equal(av.vivo.get(), null)

  limpiezas.shift()!()
  assert.equal(cancelados, 0)
  limpiezas.shift()!()
  assert.equal(cancelados, 2)
})
