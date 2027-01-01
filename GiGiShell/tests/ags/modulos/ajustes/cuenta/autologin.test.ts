// Inicio de sesión automático: lectura de la configuración de SDDM y el guion que se ejecuta como
// root. El guion se prueba de verdad (bash y awk) sobre ficheros temporales.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execAsync, ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"
import * as Gio from "../../../_procesos.ts"

const NUESTRO = "/etc/sddm.conf.d/zz-gigishell.conf"
let dropIns: string[] = []
const sesiones = new Set<string>()
let privilegiadas = 0
simular({
  "gi://GLib": { default: {
    ...GLib, FileTest: { IS_REGULAR: 1 }, get_user_name: () => "persona",
    file_test: (r: string) => sesiones.has(r),
    Dir: { open: () => { let i = 0; return { read_name: () => dropIns[i++] ?? null, close: () => {} } } },
  } },
  "gi://Gio": { default: Gio },
  "ags/process": { execAsync },
  "../../estado/shell": { withPrivilegedPrompt: <T>(f: () => T) => { privilegiadas++; return f() } },
})
const m = await import("../../../../../ags/servicios/sistema/autologin.ts")
const ini = (user: string, session = "hyprland.desktop") => `[Autologin]\nUser=${user}\nSession=${session}\n`
function limpio() { ficheros.clear(); dropIns = []; sesiones.clear(); Gio.procesos.vaciar(); privilegiadas = 0 }

test("lee el estado y detecta quién lo pisa", () => {
  limpio()
  assert.equal(m.leerAutologin().disponible, false)
  ficheros.set(NUESTRO, ini(""))
  assert.deepEqual(m.leerAutologin(), { disponible: true, activo: false, usuario: "persona", motivo: "" })
  ficheros.set(NUESTRO, ini("persona"))
  assert.equal(m.leerAutologin().activo, true)

  ficheros.set("/etc/sddm.conf", "# [Autologin]\n[Theme]\nUser=no-cuenta\n")
  assert.equal(m.leerAutologin().disponible, true)
  ficheros.set("/etc/sddm.conf", "[Autologin]\nUser=otro\n")
  const pisado = m.leerAutologin()
  assert.deepEqual([pisado.disponible, pisado.activo], [false, true])
  assert.match(pisado.motivo, /\/etc\/sddm\.conf/)

  ficheros.delete("/etc/sddm.conf")
  dropIns = ["aa-antes.conf", "zzz-despues.conf"]
  ficheros.set("/etc/sddm.conf.d/aa-antes.conf", "[Autologin]\nUser=x\n")
  assert.equal(m.leerAutologin().disponible, true, "uno anterior al nuestro no manda")
  ficheros.set("/etc/sddm.conf.d/zzz-despues.conf", "[Autologin]\nUser=\n")
  assert.match(m.leerAutologin().motivo, /zzz-despues\.conf/)
})

test("usa la ruta guardada en Ajustes, sin recargar el módulo", async () => {
  limpio()
  const guardar = (json: string) => ficheros.set("/falso/config/gigishell/rutas-servicios.json", json)
  assert.equal(m.rutaConfigSddm(), NUESTRO)
  guardar('{"sddm":"/opt/mi sddm"}')
  const otra = "/opt/mi sddm/zz-gigishell.conf"
  assert.equal(m.rutaConfigSddm(), otra)
  ficheros.set(NUESTRO, ini("persona"))
  assert.match(m.leerAutologin().motivo, /\/opt\/mi sddm\/zz-gigishell\.conf/, "el aviso nombra la ruta que falta")
  ficheros.set(otra, ini("persona"))
  assert.equal(m.leerAutologin().activo, true)
  dropIns = ["zzz.conf"]
  ficheros.set("/opt/mi sddm/zzz.conf", "[Autologin]\nUser=x\n")
  assert.match(m.leerAutologin().motivo, /\/opt\/mi sddm\/zzz\.conf/)
  const p = m.aplicarAutologin(false)
  const argv = Gio.procesos.argv()[0]
  assert.equal(argv[5], otra)
  assert.ok(!argv[3].includes("/opt/"), "la ruta no entra en el guion")
  Gio.procesos.ultimo().terminar(); await p
  guardar("{}")
  assert.equal(m.rutaConfigSddm(), NUESTRO)
})

test("sin sesión de Hyprland no se puede activar", async () => {
  limpio()
  ficheros.set(NUESTRO, "[Autologin]\nUser=\n")
  assert.equal(m.leerAutologin().disponible, false)
  await assert.rejects(m.aplicarAutologin(true))
  assert.equal(Gio.procesos.hijos.length, 0)
  sesiones.add("/usr/share/wayland-sessions/hyprland.desktop")
  assert.equal(m.leerAutologin().disponible, true)
})

test("pide permiso con pkexec y distingue cancelar de fallar", async () => {
  limpio()
  ficheros.set(NUESTRO, ini("", "hypr-inventada.desktop"))
  const activar = m.aplicarAutologin(true)
  const [programa, shell, opcion, , arg0, destino, usuario, sesion] = Gio.procesos.argv()[0]
  assert.deepEqual([programa, shell, opcion, arg0, destino, usuario, sesion],
    ["pkexec", "bash", "-c", "bash", NUESTRO, "persona", "hypr-inventada.desktop"])
  assert.equal(privilegiadas, 1)
  Gio.procesos.ultimo().terminar()
  await activar

  const desactivar = m.aplicarAutologin(false)
  assert.equal(Gio.procesos.argv()[1][6], "")
  const hijo = Gio.procesos.ultimo() as any
  hijo.get_exit_status = () => 126
  hijo.terminar({ ok: false, stderr: "ruido de polkit" })
  await assert.rejects(desactivar, (e: Error) => !e.message.includes("ruido"))

  const falla = m.aplicarAutologin(false)
  const otro = Gio.procesos.ultimo() as any
  otro.get_exit_status = () => 1
  otro.terminar({ ok: false, stderr: "disco lleno\n" })
  await assert.rejects(falla, /disco lleno/)
})

test("el guion de root solo toca User y Session de [Autologin]", async () => {
  limpio()
  ficheros.set(NUESTRO, ini(""))
  const p = m.aplicarAutologin(false)
  const guion = Gio.procesos.argv()[0][3]
  Gio.procesos.ultimo().terminar(); await p

  const dir = mkdtempSync(join(tmpdir(), "autologin-"))
  const fichero = join(dir, "sddm.conf")
  const pasar = (contenido: string, user: string) => {
    writeFileSync(fichero, contenido)
    execFileSync("bash", ["--norc", "-c", guion, "bash", fichero, user, "s.desktop"], { env: { PATH: process.env.PATH, TMPDIR: dir } })
    return readFileSync(fichero, "utf8")
  }
  try {
    assert.equal(pasar("[Theme]\nCurrent=x\nUser=intacto\n[Autologin]\nUser=viejo\nRelogin=false\n[Users]\nUser=z\n", "nuevo"),
      "[Theme]\nCurrent=x\nUser=intacto\n[Autologin]\nUser=nuevo\nRelogin=false\nSession=s.desktop\n[Users]\nUser=z\n")
    assert.equal(pasar("[Autologin]\n", ""), "[Autologin]\nUser=\nSession=s.desktop\n")
    assert.equal(pasar("[Theme]\nCurrent=x\n", "n"), "[Theme]\nCurrent=x\n\n[Autologin]\nUser=n\nSession=s.desktop\n")
    const enlace = join(dir, "enlace.conf")
    symlinkSync(fichero, enlace)
    assert.throws(() => execFileSync("bash", ["--norc", "-c", guion, "bash", enlace, "n", "s"], { stdio: "pipe" }), "no sigue enlaces")
    assert.throws(() => execFileSync("bash", ["--norc", "-c", guion, "bash", join(dir, "no-existe"), "n", "s"], { stdio: "pipe" }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
