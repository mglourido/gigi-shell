// Las órdenes del antivirus llevan rutas de ficheros descargados: se ejecutan aquí de verdad
// (con un eventd falso) para comprobar que llegan byte a byte.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { GLib, consolaAislada, createState, ejecutados, execAsync, simular } from "../energia/_falsos.ts"

const c = consolaAislada(["bash"])
after(c.borrar)
c.escribir(".local/bin/gigishell-eventd", `#!/bin/sh\nfor a in "$@"; do printf '%s\\0' "$a"; done\n`)
chmodSync(join(c.casa, ".local/bin/gigishell-eventd"), 0o755)

simular({
  "gi://GLib": { default: { ...GLib, get_home_dir: () => c.casa, get_user_runtime_dir: () => c.casa } },
  "gi://Gio": { default: {} },
  "ags": { createState, onCleanup: () => {} }, "ags/process": { execAsync },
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
