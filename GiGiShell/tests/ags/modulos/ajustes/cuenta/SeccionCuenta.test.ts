// Ajustes > Cuenta cambia contraseñas y el nombre de usuario como administrador. Se prueba el guion
// que corre como root (con `usermod` y `chpasswd` falsos sobre un HOME temporal) y lo que la
// sección le pasa: valores como argumentos y contraseñas por stdin.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import test, { after } from "node:test"
import { arbol, componenteVacio, prop, textos } from "../../../_gtk.ts"
import { Subprocess, SubprocessFlags, procesos } from "../../../_procesos.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { consolaAislada, turno } from "../../../servicios/energia/_falsos.ts"
import textosCuenta from "../../../../../ags/textos/ajustes/cuenta.json" with { type: "json" }

const avisos = textosCuenta.avisos
let autologin = { disponible: true, activo: true, usuario: "ana", motivo: "" }
let entrada = ""

const Gio = {
  SubprocessFlags,
  Cancellable: class { cancel() {} },
  Subprocess: {
    new: (argv: string[]) => {
      const hijo: any = Subprocess.new(argv)
      const comunicar = hijo.communicate_utf8_async
      hijo.communicate_utf8_async = (dato: string, c: unknown, cb: any) => { entrada = dato; comunicar(dato, c, cb) }
      hijo.get_exit_status = () => hijo.codigo ?? 1
      return hijo
    },
  },
}

let m: any
let guionCuenta = ""
if (!sinAgs) {
  const { GLib } = await import("../../../_tsx.ts")
  GLib.get_user_name = () => "ana"
  GLib.get_host_name = () => "equipo"
  m = await cargarTsx("ags/modulos/ajustes/cuenta/SeccionCuenta.tsx", {
    dobles: {
      "gi://Gio": { default: Gio },
      "ags/estado/shell": { withPrivilegedPrompt: (f: () => unknown) => f() },
      "ags/modulos/ajustes/cuenta/avatar": {},
      "ags/modulos/ajustes/cuenta/elegirFotoPerfil": {},
      "ags/servicios/sistema/autologin": {
        rutaConfigSddm: () => "/etc/sddm.conf.d/inventado.conf", leerAutologin: () => autologin,
      },
      "ags/modulos/ajustes/componentes": Object.fromEntries(["AjusteInterruptor", "BotonAjustes",
        "EntradaTextoAjustes", "FilaAjuste", "TarjetaAjustes", "TextoInformativo"].map((n) => [n, componenteVacio(n)])),
    },
  })
  const { actualizarCuenta } = await import("../../../../../ags/servicios/sistema/cuentaLinux.ts")
  const peticion = actualizarCuenta({ usuario: "ana", nombre: "", login: "ana", contrasena: "", contrasenaRoot: "", actualizarAutologin: false })
  guionCuenta = procesos.ultimo().argv[3]
  procesos.ultimo().terminar()
  await peticion
  procesos.vaciar()

}

// ── El guion que se ejecuta como root ────────────────────────────────────────

const consola = sinAgs ? null : consolaAislada(["awk", "mktemp", "rm", "cat"])
after(() => consola?.borrar())
consola?.anotar("usermod")
const buscar = (p: string) => process.env.PATH!.split(":").map((d) => join(d, p)).find((r) => existsSync(r))!
const conInstall = () => consola?.falso("install", `exec '${buscar("install")}' "$@"`)
conInstall()

function guion(argumentos: string[], stdin = "") {
  const registro = join(consola!.casa, "ordenes.log")
  execFileSync("rm", ["-f", registro, join(consola!.casa, "claves")])
  consola!.falso("chpasswd", `IFS= read -r l; printf '%s\\n' "$l" >> '${consola!.casa}/claves'`)
  const salida = execFileSync(buscar("bash"), ["--norc", "-c", guionCuenta, "bash", ...argumentos],
    { env: { PATH: join(consola!.casa, "bin") }, input: stdin, encoding: "utf8" })
  const leer = (r: string) => { try { return readFileSync(r, "utf8").trim().split("\n") } catch { return [] } }
  return { salida: salida.trim(), ordenes: leer(registro), claves: leer(join(consola!.casa, "claves")) }
}

test("cada contraseña va a su cuenta, en el orden en que llegan y sin tocar lo demás", { skip: sinAgs }, () => {
  assert.deepEqual(guion(["ana", "", "ana", "1", "1", ""], "de ana\nde root\n"),
    { salida: "", ordenes: [], claves: ["ana:de ana", "root:de root"] })
  assert.deepEqual(guion(["ana", "", "ana", "0", "1", ""], "solo root\n").claves, ["root:solo root"])
  assert.deepEqual(guion(["ana", "", "ana", "1", "0", ""], "con \\ y : raros\n").claves, ["ana:con \\ y : raros"])
})

test("un nombre con comillas o sustituciones llega literal, sin ejecutarse", { skip: sinAgs }, () => {
  const nombre = `Ana "$(usermod --inyectado)" \`id\``
  assert.deepEqual(guion(["ana", nombre, "ana", "0", "0", ""]).ordenes, [`usermod -c ${nombre} ana`])
})

// El `awk` va dentro de un template literal: sus barras tienen que ir dobladas.
test("al renombrar, el autologin de SDDM sigue al usuario solo si apuntaba a él", { skip: sinAgs }, () => {
  const conf = join(consola!.casa, "sddm.conf")
  const escribir = (u: string) => consola!.escribir("sddm.conf",
    `[General]\nUser=ana\n\n[Autologin]\n  User = ${u}\nSession=x\n`)
  escribir("ana")
  assert.deepEqual(guion(["ana", "", "eva", "0", "0", conf]), { salida: "", ordenes: ["usermod -l eva ana"], claves: [] })
  assert.equal(readFileSync(conf, "utf8"), "[General]\nUser=ana\n\n[Autologin]\nUser=eva\nSession=x\n")
  escribir("otra")
  guion(["ana", "", "eva", "0", "0", conf])
  assert.match(readFileSync(conf, "utf8"), / {2}User = otra/)
})

test("al renombrar no se escribe a través de un enlace", { skip: sinAgs }, () => {
  consola!.escribir("real.conf", "[Autologin]\nUser=ana\n")
  const enlace = join(consola!.casa, "enlace.conf")
  symlinkSync(join(consola!.casa, "real.conf"), enlace)
  assert.equal(guion(["ana", "", "eva", "0", "0", enlace]).salida, "AUTOLOGIN_NO_ACTUALIZADO")
  assert.match(readFileSync(enlace, "utf8"), /User=ana/)
})

test("si no se puede actualizar el autologin se avisa sin dar el cambio por fallido", { skip: sinAgs }, () => {
  consola!.escribir("sddm.conf", "[Autologin]\nUser=ana\n")
  consola!.falso("install", "exit 1")
  assert.equal(guion(["ana", "", "eva", "0", "0", join(consola!.casa, "sddm.conf")]).salida, "AUTOLOGIN_NO_ACTUALIZADO")
  conInstall()
})

// ── La sección ───────────────────────────────────────────────────────────────

const asentar = async () => { for (let i = 0; i < 6; i++) await turno() }

function seccion() {
  const raiz = m.default()
  const entradas = arbol(raiz).filter((n) => n.tipo === "EntradaTextoAjustes")
  const porTexto = (p: string) => entradas.find((n) => n.props.placeholderText === p)
  const t = textosCuenta
  const escribir = (e: any, texto: string) => e.props.onChanged({ get_text: () => texto, text: texto })
  const guardar = arbol(raiz).find((n) => n.props.label === t.acciones.guardar)
  return {
    raiz, guardar,
    usuario: (v: string) => escribir(entradas.find((n) => n.props.text === "ana"), v),
    nombre: (v: string) => escribir(porTexto(t.datosPersonales.nombreCompleto.placeholder), v),
    clave: (v: string, repetida = v) => {
      escribir(porTexto(t.seguridad.nuevaContrasena.placeholder), v)
      escribir(porTexto(t.seguridad.confirmarContrasena.placeholder), repetida)
    },
    aplicar: async () => { procesos.vaciar(); entrada = ""; void guardar.props.onClicked(); await asentar() },
    aviso: () => textos(raiz).join("\n"),
  }
}

test("sin cambios, con un login imposible o contraseñas distintas no se pide permiso", { skip: sinAgs }, async () => {
  const s = seccion()
  assert.equal(prop(s.guardar, "sensitive"), false)
  await s.aplicar()
  assert.ok(s.aviso().includes(avisos.sinCambios))
  for (const malo of ["Ana", "1ana", "a b", "", "x".repeat(33), "ana;rm"]) {
    s.usuario(malo)
    await s.aplicar()
    assert.ok(s.aviso().includes(avisos.usuarioInvalido), malo)
    assert.deepEqual(procesos.argv(), [])
  }
  s.usuario("ana")
  s.clave("1234", "1235")
  await s.aplicar()
  assert.ok(s.aviso().includes(avisos.contrasenasNoCoinciden))
  assert.deepEqual(procesos.argv(), [])
})

test("una sola escalada con pkexec: argumentos aparte y contraseña por stdin", { skip: sinAgs }, async () => {
  const s = seccion()
  s.usuario(" eva ")
  s.nombre("Eva Inventada")
  s.clave("1234")
  assert.equal(prop(s.guardar, "sensitive"), true)
  await s.aplicar()
  assert.equal(procesos.hijos.length, 1)
  const [pkexec, bash, c, guionPasado, cero, ...args] = procesos.ultimo().argv
  assert.deepEqual([pkexec, bash, c, guionPasado, cero], ["pkexec", "bash", "-c", guionCuenta, "bash"])
  assert.deepEqual(args, ["ana", "Eva Inventada", "eva", "1", "0", "/etc/sddm.conf.d/inventado.conf"])
  assert.equal(entrada, "1234\n")
  procesos.ultimo().terminar()
  await asentar()
  assert.ok(s.aviso().includes(avisos.cuentaActualizadaReinicio))
  assert.equal(prop(s.guardar, "sensitive"), false)
})

test("sin autologin activo no se pasa la ruta de SDDM", { skip: sinAgs }, async () => {
  autologin = { ...autologin, activo: false }
  const s = seccion()
  s.nombre("Ana")
  await s.aplicar()
  assert.equal(procesos.ultimo().argv.at(-1), "")
  assert.equal(entrada, "")
  procesos.ultimo().terminar()
  await asentar()
  autologin = { ...autologin, activo: true }
})

test("cancelar el diálogo y los errores de usermod se explican, sin dar el cambio por hecho", { skip: sinAgs }, async () => {
  for (const [codigo, stderr, esperado] of [
    [126, "ruido", avisos.autorizacionCancelada],
    [127, "", avisos.autorizacionCancelada],
    [8, "usermod: user ana is currently used by process 1", "user ana is currently used by process 1"],
    [1, "", avisos.operacionFallida],
  ] as const) {
    const s = seccion()
    s.usuario("eva")
    await s.aplicar()
    ;(procesos.ultimo() as any).codigo = codigo
    procesos.ultimo().terminar({ ok: false, stderr })
    await asentar()
    assert.ok(s.aviso().includes(esperado), `${codigo}: ${s.aviso()}`)
    assert.equal(prop(s.guardar, "sensitive"), true)
  }
})
