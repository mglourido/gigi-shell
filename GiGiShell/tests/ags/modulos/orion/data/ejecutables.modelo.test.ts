// Las líneas de shell que Orion construye se ejecutan aquí DE VERDAD, con /bin/sh, intérpretes
// falsos en el PATH y ficheros temporales con nombres hostiles: un fallo de entrecomillado se ve
// como argumentos partidos o como el fichero `CANARIO` creado.
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  comandoEjecutable, comandoPersonalizado, comandoComoRoot, separarConsulta, sanitizarComandos,
  parsearFind, tienePrioridad, programaDeExec, limpiarExec, carpetaCorta, normalizarCarpeta,
  expandirCarpeta, extensionDe, nombreBusqueda,
} from "../../../../../ags/modulos/orion/data/ejecutables.modelo.ts"

const raiz = mkdtempSync(join(tmpdir(), "orion-ejec-"))
const bin = join(raiz, "bin")
mkdirSync(bin)
after(() => rmSync(raiz, { recursive: true, force: true }))

// Cada falso imprime su nombre, la carpeta desde la que corre y un argumento por línea.
for (const nombre of ["python3", "java", "xdg-open", "bash", "gcc"]) {
  writeFileSync(join(bin, nombre), `#!/bin/sh\nprintf '%s\\n' ${nombre} "$PWD" "$@"\n`)
  chmodSync(join(bin, nombre), 0o755)
}
// `sh`, `env` y `chmod` son los reales; `pkexec` y `kitty` solo ejecutan lo que reciben.
for (const real of ["sh", "env", "chmod"]) {
  symlinkSync(execFileSync("/bin/sh", ["-c", `command -v ${real}`], { encoding: "utf8" }).trim(), join(bin, real))
}
writeFileSync(join(bin, "pkexec"), `#!/bin/sh\nexec "$@"\n`)
writeFileSync(join(bin, "kitty"), `#!/bin/sh\nshift\nexec "$@"\n`)
chmodSync(join(bin, "pkexec"), 0o755)
chmodSync(join(bin, "kitty"), 0o755)

const correr = (linea: string) => execFileSync("/bin/sh", ["-c", linea], {
  cwd: raiz, env: { PATH: bin }, encoding: "utf8",
}).split("\n").slice(0, -1)

// Carpeta y nombre con todo lo que rompe un entrecomillado descuidado.
const carpeta = join(raiz, "mis juegos (v2) 'beta' $HOME")
mkdirSync(carpeta)
const fichero = (nombre: string, contenido = "") => {
  const ruta = join(carpeta, nombre)
  writeFileSync(ruta, contenido)
  return ruta
}
const sinCanario = () => assert.equal(existsSync(join(raiz, "CANARIO")) || existsSync(join(carpeta, "CANARIO")), false,
  "el nombre del fichero se ha ejecutado como código")

const HOSTIL = `it's "raro"; $(touch CANARIO) \`touch CANARIO\` & x`

test("cada tipo se abre con su intérprete, desde su carpeta y con la ruta intacta", () => {
  for (const [ext, esperado] of [["py", ["python3", carpeta]], ["jar", ["java", carpeta, "-jar"]], ["sh", ["bash", carpeta]]] as const) {
    const ruta = fichero(`${HOSTIL}.${ext}`)
    assert.deepEqual(correr(comandoEjecutable(ruta, false)), [...esperado, ruta])
  }
  const pdf = fichero(`${HOSTIL}.pdf`)
  assert.deepEqual(correr(comandoEjecutable(pdf, true)), ["xdg-open", raiz, pdf], "el bit no convierte un PDF en programa")
  const suelto = fichero("datos sin extension")
  assert.equal(correr(comandoEjecutable(suelto, false))[0], "xdg-open")
  sinCanario()
})

test("un .AppImage sin bit se hace ejecutable y corre; un .sh con bit respeta su shebang", () => {
  const app = fichero(`${HOSTIL}.AppImage`, "#!/bin/sh\necho appimage\n")
  chmodSync(app, 0o644)
  assert.deepEqual(correr(comandoEjecutable(app, false)), ["appimage"])
  const script = fichero("con bit.sh", "#!/bin/sh\necho propio\n")
  chmodSync(script, 0o755)
  assert.deepEqual(correr(comandoEjecutable(script, true)), ["propio"])
  sinCanario()
})

test("regla del usuario: marcadores entrecomillados, ruta al final si falta y en terminal", () => {
  const c = fichero(`${HOSTIL}.c`)
  const nombre = HOSTIL
  const regla = { ext: "c", comando: "gcc {archivo} -o {nombre} -I{carpeta}", terminal: false }
  assert.deepEqual(correr(comandoEjecutable(c, false, [regla])), ["gcc", carpeta, c, "-o", nombre, `-I${carpeta}`])
  assert.deepEqual(correr(comandoPersonalizado({ ext: "c", comando: "gcc", terminal: false }, c)), ["gcc", carpeta, c])
  assert.deepEqual(correr(comandoPersonalizado({ ext: "c", comando: "gcc -Wall", terminal: true }, c)), ["gcc", carpeta, "-Wall", c])
  sinCanario()
})

test("un nombre de fichero que CONTIENE un marcador no se sustituye ni ejecuta nada", () => {
  for (const nombre of ["{nombre}$(touch CANARIO)", "{carpeta};touch CANARIO;", "{archivo} & touch CANARIO"]) {
    const ruta = fichero(`${nombre}.c`)
    for (const comando of ["gcc", "gcc {archivo} -o {nombre}"]) {
      const salida = correr(comandoPersonalizado({ ext: "c", comando, terminal: false }, ruta))
      assert.equal(salida[2], ruta)
      sinCanario()
    }
  }
})

test("como root: la línea llega entera a `sh -c` y solo se pasan las variables que existen", () => {
  const py = fichero("root's tool.py")
  const linea = comandoComoRoot(comandoEjecutable(py, false), {
    DISPLAY: ":0", WAYLAND_DISPLAY: "", XDG_RUNTIME_DIR: null, XAUTHORITY: undefined,
  })
  assert.ok(linea.startsWith("pkexec env 'DISPLAY=:0' sh -c "))
  assert.deepEqual(correr(linea), ["python3", carpeta, py])
  sinCanario()
})

test("separarConsulta: solo lo que termina en una extensión busca ficheros", () => {
  assert.deepEqual(separarConsulta("  Factura 2024.PDF "), { base: "Factura 2024", ext: "pdf" })
  assert.deepEqual(separarConsulta(".jar"), { base: "", ext: "jar" })
  for (const no of ["firefox", "v1.2", "3.14", "x.", "a.extensionlarga", "nota.tar gz"]) {
    assert.equal(separarConsulta(no), null, no)
  }
  assert.equal(extensionDe("/a.b/fichero"), null)
  assert.equal(extensionDe("/a/.bashrc"), null)
  assert.equal(nombreBusqueda("/a/Mi.Juego.AppImage"), "mi.juego")
})

test("parsearFind descarta líneas rotas y un nombre con salto de línea no inventa entradas", () => {
  const salida = [
    "1700000000.5\t755\t/d/Juego.AppImage",
    "1700000001\t644\t/d/con\ttab.pdf",
    "find: '/d/x': Permiso denegado",
    "\t755\t/d/sin-fecha",
    "1700000002\t??\t/d/sin-permisos",
    "1700000003\t755\t/d/partido",
    "1\t755\tresto del nombre.sh",
    "",
  ].join("\n")
  assert.deepEqual(parsearFind(salida, null).map(f => [f.ruta, f.ejecutable]), [
    ["/d/Juego.AppImage", true], ["/d/con\ttab.pdf", false], ["/d/partido", true],
  ])
  assert.deepEqual(parsearFind(salida, "appimage").map(f => f.ruta), ["/d/Juego.AppImage"])
})

test("prioridad: solo programas con bit, no un PNG de un USB en FAT", () => {
  const f = (ruta: string, ejecutable: boolean) => ({ ruta, ejecutable, mtime: 0 })
  assert.equal(tienePrioridad(f("/u/foto.png", true)), false)
  assert.equal(tienePrioridad(f("/u/juego.sh", true)), true)
  assert.equal(tienePrioridad(f("/u/binario", true)), true)
  assert.equal(tienePrioridad(f("/u/juego.sh", false)), false)
})

test("Exec de .desktop: códigos de campo fuera y envoltorios sin programa propio", () => {
  assert.equal(limpiarExec("app --abrir %U %f"), "app --abrir")
  assert.equal(programaDeExec('"/opt/Mi App/app" %U'), "/opt/Mi App/app")
  assert.equal(programaDeExec("visor %F"), "visor")
  for (const exec of ["flatpak run org.ejemplo.App", "/usr/bin/env A=1 app", "steam steam://rungameid/1", ""]) {
    assert.equal(programaDeExec(exec), null, exec)
  }
})

test("carpetas: con ~, sin barra final, y recortadas por el medio", () => {
  assert.equal(normalizarCarpeta(" /casa/u/Juegos// ", "/casa/u"), "~/Juegos")
  assert.equal(normalizarCarpeta("/casa/user2", "/casa/u"), "/casa/user2")
  assert.equal(normalizarCarpeta("relativa/x", "/casa/u"), null)
  assert.equal(normalizarCarpeta("  ", "/casa/u"), null)
  assert.equal(expandirCarpeta("~/Juegos", "/casa/u"), "/casa/u/Juegos")
  const larga = "/casa/u/Descargas/uno/dos/tres/cuatro/cinco/proyecto final/f.sh"
  const corta = carpetaCorta(larga, "/casa/u", 30)
  assert.ok(corta.length <= 30, corta)
  assert.ok(corta.startsWith("~/Descargas/…/") && corta.endsWith("proyecto final"), corta)
  assert.ok(carpetaCorta(`/casa/u/${"x".repeat(80)}/f`, "/casa/u", 20).length <= 20)
})

test("reglas guardadas: entradas inválidas fuera y gana la última de cada extensión", () => {
  assert.deepEqual(sanitizarComandos([
    null, "x", { ext: "c", comando: "  " }, { ext: "no vale", comando: "a" },
    { ext: ".C", comando: "viejo" }, { ext: "c", comando: " nuevo ", terminal: "si" },
  ]), [{ ext: "c", comando: "nuevo", terminal: false }])
})
