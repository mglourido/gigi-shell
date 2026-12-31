// La salida REAL de esta máquina pasada por los parsers REALES del shell. Los tests de `tests/ags/`
// usan datos inventados: siguen en verde aunque el kernel o un paquete cambie de formato. Solo lectura.
import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { execFile, execFileSync, spawnSync } from "node:child_process"
import {
  accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync,
  writeFileSync,
} from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { homedir, tmpdir } from "node:os"
import { basename, join } from "node:path"
import { interpretarMuestraCpu, interpretarRamUsadaGiB, elegirProcesosTop, calcularUsoCpu } from "../../ags/servicios/sistema/recursosDatos.ts"
import { clasificarCapturas } from "../../ags/servicios/multimedia/capturasMicrofono.ts"
import { parseAvailableModes, buildMonitorSpecLua, modoMasCercanoAHz } from "../../ags/servicios/pantalla/modes.ts"
import { parseModetestCaps } from "../../ags/servicios/pantalla/caps.ts"
import { scopesVivos } from "../../ags/servicios/energia/suspensionFalsa/scopesApps.ts"
import { parsearMonitores } from "../../ags/modulos/ajustes/sistema/monitores.ts"
import { parseBtime } from "../../ags/modulos/notificaciones/cleanup/btime.ts"
import { extraerInicioProceso, extraerPadreProceso } from "../../ags/servicios/aplicaciones/procesos.ts"
import { parsearControles } from "../../ags/servicios/camara/controlesDatos.ts"
import { parsearFormatos } from "../../ags/servicios/camara/formatosDatos.ts"
import { leerHistorial, leerVivo } from "../../ags/servicios/seguridad/antivirusDatos.ts"
import { simular } from "../ags/servicios/energia/_falsos.ts"

const raiz = join(import.meta.dirname, "../..")
const rompe = (...ficheros: string[]) => `Rompería: ${ficheros.join(", ")}`

/** stdout con LC_ALL=C; `null` si el programa no está. */
function salida(programa: string, args: string[], env: Record<string, string> = {}): string | null {
  const r = spawnSync(programa, args, { encoding: "utf8", env: { ...process.env, LC_ALL: "C", ...env }, timeout: 20_000 })
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return null
  assert.equal(r.status, 0, `\`${programa} ${args.join(" ")}\`: ${r.stderr?.slice(0, 300)}`)
  return r.stdout
}

function monitores(t: TestContext): any[] {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) { t.skip("sin sesión de Hyprland"); return [] }
  const texto = salida("hyprctl", ["monitors", "all", "-j"])
  if (texto === null) { t.skip("sin hyprctl"); return [] }
  return JSON.parse(texto)
}

/** Una función no exportada de un módulo con imports de GTK, sacada de su fuente tal como está. */
function funcionDe(ruta: string, nombre: string): (...args: any[]) => any {
  const fuente = readFileSync(join(raiz, ruta), "utf8")
  const trozo = new RegExp(`^(?:export )?function ${nombre}\\b[\\s\\S]*?^}`, "m").exec(fuente)
  assert.ok(trozo, `el test ya no encuentra ${nombre} en ${ruta}: actualízalo`)
  return new Function(`${stripTypeScriptTypes(trozo[0].replace(/^export /, ""))}; return ${nombre}`)()
}

test("/proc/stat y /proc/meminfo se interpretan", () => {
  const leer = (ruta: string) => readFileSync(ruta, "utf8")
  const antes = interpretarMuestraCpu(leer("/proc/stat"))
  const aviso = rompe("ags/servicios/sistema/recursosDatos.ts")
  assert.ok(antes, aviso)
  execFileSync("sleep", ["0.2"])
  const uso = calcularUsoCpu(antes, interpretarMuestraCpu(leer("/proc/stat"))!)
  assert.ok(uso === null || (uso >= 0 && uso <= 100), `uso de CPU ${uso}. ${aviso}`)
  assert.ok(interpretarRamUsadaGiB(leer("/proc/meminfo"))! > 0, aviso)
})

test("la salida de ps se interpreta", (t) => {
  const texto = salida("ps", ["axch", "-o", "pcpu,rss,comm"])
  if (texto === null) return t.skip("sin ps")
  const { cpu, ram } = elegirProcesosTop(texto)
  const aviso = rompe("ags/servicios/sistema/recursos.ts")
  assert.match(cpu ?? "", /^.+ \([\d.]+%\)$/, aviso)
  assert.match(ram ?? "", /^.+ \([\d.]+G\)$/, aviso)
})

test("las capturas de audio de pactl se clasifican", (t) => {
  if (spawnSync("pactl", ["info"], { timeout: 10_000 }).status !== 0) return t.skip("sin servidor de audio")
  const texto = salida("pactl", ["-f", "json", "list", "source-outputs"])!
  const aviso = rompe("ags/servicios/multimedia/capturasMicrofono.ts")
  const lista = JSON.parse(texto)
  assert.equal(clasificarCapturas(texto).size, lista.length, `pactl ya no da \`index\` numérico. ${aviso}`)
  for (const captura of lista) {
    assert.equal(typeof captura.source, "number", aviso)
    assert.equal(typeof captura.properties?.["node.name"], "string", aviso)
  }
  // Sin capturas abiertas, la misma forma se comprueba sobre las fuentes.
  for (const fuente of JSON.parse(salida("pactl", ["-f", "json", "list", "sources"])!)) {
    assert.equal(typeof fuente.index, "number", aviso)
    assert.equal(typeof fuente.properties, "object", aviso)
  }
})

test("el fondo de awww se sigue localizando por salida", (t) => {
  const r = spawnSync("awww", ["query"], { encoding: "utf8", timeout: 10_000 })
  if (r.status !== 0 || !r.stdout.trim()) return t.skip("sin awww-daemon")
  const ruta = funcionDe("ags/modulos/barra/escritorios/fondoMiniatura.ts", "rutaFondoDeSalida")
  const aviso = `\`awww query\` cambió de formato. ${rompe("ags/modulos/barra/escritorios/fondoMiniatura.ts",
    "transicion-fondo/src/awww.rs", "hypr/scripts/wallpaper.sh")}`
  for (const linea of r.stdout.trim().split("\n")) {
    const partes = /^: (\S+): \d+x\d+, scale: [\d.]+, currently displaying: (image|color): .+$/.exec(linea)
    assert.ok(partes, aviso)
    if (partes[2] === "image") assert.ok(existsSync(ruta(r.stdout, partes[1]) ?? ""), aviso)
  }
})

test("los modos de cada monitor se interpretan y Hyprland acepta la regla que AGS escribe", (t) => {
  const lista = monitores(t).filter((m) => !m.disabled)
  if (!lista.length) return t.skip("sin monitores")
  const aviso = rompe("ags/servicios/pantalla/modes.ts", "ags/servicios/pantalla/service.ts")
  const reglas: string[] = []
  for (const m of lista) {
    assert.ok(Object.keys(parseAvailableModes(m.availableModes)).length, aviso)
    const modo = modoMasCercanoAHz(m.availableModes, m.width, m.height, m.refreshRate)
    assert.ok(modo, `el modo actual no está en availableModes. ${aviso}`)
    reglas.push(`hl.monitor(${buildMonitorSpecLua({ name: m.name, position: "0x0",
      pref: { mode: modo!, scale: m.scale, transform: m.transform, bitdepth: 10, cm: "srgb",
        sdrBrightness: 1, sdrSaturation: 1, mirrorOf: "none" } })})`)
  }
  reglas.push(`hl.monitor(${buildMonitorSpecLua({ name: "DP-9", position: "auto", pref: { enabled: false } })})`)

  const tmp = mkdtempSync(join(tmpdir(), "contrato-"))
  try {
    mkdirSync(join(tmp, "run"), { mode: 0o700 })
    writeFileSync(join(tmp, "reglas.lua"), reglas.join("\n") + "\n")
    const r = spawnSync("Hyprland", ["--verify-config", "-c", join(tmp, "reglas.lua")], {
      encoding: "utf8", timeout: 60_000,
      env: { PATH: "/usr/bin:/bin", HOME: tmp, XDG_RUNTIME_DIR: join(tmp, "run"), LC_ALL: "C.UTF-8" },
    })
    if (r.error) return t.skip("sin Hyprland")
    assert.equal(r.status, 0, `${r.stdout.split("Config parsing result:")[1]}\n${aviso}`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test("modetest da las capacidades de los conectores que AGS busca por nombre", (t) => {
  // Abrir una GPU dormida la despierta: solo si todas las del controlador están ya en marcha.
  const tarjetas = existsSync("/sys/class/drm") ? readdirSync("/sys/class/drm").filter((n) => /^card\d$/.test(n)) : []
  const porControlador = new Map<string, boolean>()
  for (const tarjeta of tarjetas) {
    const dispositivo = `/sys/class/drm/${tarjeta}/device`
    if (!existsSync(`${dispositivo}/driver`)) continue
    const controlador = basename(readlinkSync(`${dispositivo}/driver`))
    const estado = existsSync(`${dispositivo}/power/runtime_status`)
      ? readFileSync(`${dispositivo}/power/runtime_status`, "utf8").trim() : "unsupported"
    const despierta = ["active", "unsupported"].includes(estado)
    porControlador.set(controlador, despierta && porControlador.get(controlador) !== false)
  }
  const controladores = [...porControlador].filter(([c, despierta]) => despierta && c !== "nvidia").map(([c]) => c)
  if (!controladores.length) return t.skip("sin GPU no NVIDIA despierta")
  const conectados = monitores(t).map((m) => m.name)
  if (!conectados.length) return

  const caps: Record<string, unknown> = {}
  for (const controlador of controladores) {
    const texto = salida("modetest", ["-M", controlador, "-c"])
    if (texto === null) return t.skip("sin modetest")
    Object.assign(caps, parseModetestCaps(texto))
  }
  const vistos = conectados.filter((n) => n in caps)
  // En un híbrido puede haber salidas de la GPU que no se ha consultado.
  const todas = controladores.length === porControlador.size
  assert.ok(todas ? vistos.length === conectados.length : Object.keys(caps).length > 0,
    `modetest y Hyprland no nombran igual los conectores (${Object.keys(caps)} / ${conectados}). `
    + rompe("ags/servicios/pantalla/caps.ts", "ags/servicios/pantalla/service.ts"))
})

test("la hora de arranque, y el inicio y el padre de un proceso, se leen de /proc", () => {
  const aviso = rompe("ags/modulos/notificaciones/cleanup/btime.ts", "ags/servicios/aplicaciones/procesos.ts")
  const btime = parseBtime(readFileSync("/proc/stat", "utf8"))
  const uptime = Number(readFileSync("/proc/uptime", "utf8").split(" ")[0])
  assert.ok(btime !== null && Math.abs(Date.now() / 1000 - uptime - btime) < 3600 * 24, aviso)
  const propio = readFileSync("/proc/self/stat", "utf8")
  assert.equal(extraerPadreProceso(propio), process.ppid, aviso)
  assert.match(extraerInicioProceso(propio) ?? "", /^\d+$/, aviso)
  // starttime va en ticks desde el arranque: tiene que situar el nacimiento de este proceso.
  const nacido = Number(extraerInicioProceso(propio)) / Number(salida("getconf", ["CLK_TCK"]))
  assert.ok(Math.abs(uptime - process.uptime() - nacido) < 5, aviso)
})

test("los scopes de las apps se reconocen en la salida de systemctl", (t) => {
  const args = ["--user", "list-units", "--type=scope", "--no-legend", "--plain"]
  const r = spawnSync("systemctl", args, { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, timeout: 20_000 })
  if (r.status !== 0) return t.skip("sin systemd de usuario")
  const unidades = r.stdout.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((u) => u.startsWith("app-"))
  if (!unidades.length) return t.skip("sin apps en scopes")
  const vivos = scopesVivos(r.stdout)
  const aviso = rompe("ags/servicios/energia/suspensionFalsa/scopesApps.ts", "ags/servicios/energia/suspensionFalsa/congelarApps.ts")
  // Sin volcar en el fallo qué aplicaciones hay abiertas.
  assert.equal(vivos.length, unidades.length, aviso)
  assert.ok(vivos.every((v) => unidades.includes(v.unidad)), aviso)
  assert.ok(vivos.every((v) => v.nombre && !v.nombre.endsWith(".scope")), aviso)
})

test("la ficha de pantallas se rellena con lo que da Hyprland", (t) => {
  const reales = monitores(t).filter((m) => !m.disabled)
  if (!reales.length) return t.skip("sin monitores encendidos")
  const fichas = parsearMonitores(JSON.stringify(reales))
  const aviso = rompe("ags/modulos/ajustes/sistema/monitores.ts")
  assert.equal(fichas.length, reales.length, aviso)
  for (const [i, ficha] of fichas.entries()) {
    assert.equal(ficha.conector, reales[i].name, aviso)
    assert.ok(ficha.ancho > 0 && ficha.alto > 0 && ficha.frecuencia > 0 && ficha.escala > 0, aviso)
    assert.ok(ficha.formatoColor, aviso)
  }
})

test("los controles y formatos de la cámara se interpretan enteros", (t) => {
  const nodos = (existsSync("/dev") ? readdirSync("/dev") : []).filter((n) => /^video\d+$/.test(n)).map((n) => `/dev/${n}`)
    .filter((n) => { try { accessSync(n, constants.R_OK); return true } catch { return false } })
  if (!nodos.length) return t.skip("sin cámara accesible")
  const aviso = rompe("ags/servicios/camara/controlesDatos.ts", "ags/servicios/camara/formatosDatos.ts")
  for (const nodo of nodos) {
    const controles = salida("v4l2-ctl", ["-d", nodo, "--list-ctrls-menus"])
    if (controles === null) return t.skip("sin v4l2-ctl")
    const declarados = controles.split("\n").filter((l) => /0x[0-9a-f]{8} \(/.test(l)).length
    assert.equal(parsearControles(controles).length, declarados, aviso)
    const formatos = salida("v4l2-ctl", ["-d", nodo, "--list-formats-ext"])!
    if (/\[\d+\]: '/.test(formatos)) assert.ok(parsearFormatos(formatos).length, aviso)
  }
})

test("edid-decode sigue nombrando el HDR como lo busca Ajustes", (t) => {
  const ruta = spawnSync("sh", ["-c", "command -v edid-decode"], { encoding: "utf8" }).stdout.trim()
  if (!ruta) return t.skip("sin edid-decode")
  // Ningún panel tiene por qué ser HDR: se miran los textos que el programa sabe escribir.
  const binario = readFileSync(ruta)
  for (const texto of ["HDR Static Metadata", "SMPTE ST 2084", "Hybrid Log-Gamma"]) {
    assert.ok(binario.includes(texto), `ya no escribe «${texto}». ${rompe("ags/servicios/pantalla/service.ts",
      "ags/servicios/pantalla/caps.ts")}`)
  }
})

test("el antivirus que escribe el daemon se lee sin perder entradas", (t) => {
  const real = (ruta: string) => { try { return readFileSync(ruta, "utf8") } catch { return null } }
  const historial = real(join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "gigishell/antivirus.json"))
  const vivo = process.env.XDG_RUNTIME_DIR ? real(join(process.env.XDG_RUNTIME_DIR, "gigishell-antivirus.json")) : null
  if (historial === null && vivo === null) return t.skip("el daemon no ha escrito nada")
  const aviso = rompe("eventd/src/cola.rs", "ags/servicios/seguridad/antivirusDatos.ts")
  // Solo recuentos: en el fallo no puede salir el nombre de ningún fichero del usuario.
  if (historial !== null) {
    const crudo = JSON.parse(historial), leido = leerHistorial(historial)
    for (const lista of ["sinAnalizar", "amenazas", "ignorados"] as const) {
      assert.equal(leido[lista].length, crudo[lista]?.length ?? 0, `${lista}. ${aviso}`)
    }
  }
  if (vivo !== null) {
    const crudo = JSON.parse(vivo), leido = leerVivo(vivo)
    assert.equal(leido?.pid, crudo.pid, aviso)
    for (const lista of ["forzados", "automaticos"] as const) {
      assert.equal(leido![lista].length, crudo[lista]?.length ?? 0, `${lista}. ${aviso}`)
    }
  }
})

test("el analizador de disco instalado analiza y limpia como espera Ajustes (en un HOME temporal)", async (t) => {
  const binario = join(homedir(), ".local/bin/gigishell-almacenamiento")
  if (!existsSync(binario)) return t.skip("sin gigishell-almacenamiento instalado")
  const casa = mkdtempSync(join(tmpdir(), "contrato-disco-"))
  t.after(() => rmSync(casa, { recursive: true, force: true }))
  // Sin `sudo` ni `pkexec` en el PATH: nada puede salir del HOME temporal.
  mkdirSync(join(casa, "bin"))
  for (const programa of ["pacman", "flatpak", "git"]) {
    const ruta = spawnSync("sh", ["-c", `command -v ${programa}`], { encoding: "utf8" }).stdout.trim()
    if (ruta) symlinkSync(ruta, join(casa, "bin", programa))
  }
  const ejecutar = ([, ...args]: string[]) => new Promise<string>((resolver, rechazar) => {
    execFile(binario, args, { env: { HOME: casa, PATH: join(casa, "bin"), GIGISHELL_DU_TIMEOUT: "20" }, timeout: 60_000 },
      (error, stdout) => error ? rechazar(error) : resolver(stdout))
  })
  const ficheros = new Map<string, string>()
  simular({
    "gi://GLib": { default: {
      get_user_cache_dir: () => join(casa, ".cache"), get_home_dir: () => casa,
      build_filenamev: (p: string[]) => p.join("/"), path_get_dirname: (p: string) => p.slice(0, p.lastIndexOf("/")),
      mkdir_with_parents: () => 0, file_set_contents: (r: string, c: string) => (ficheros.set(r, c), true),
      file_get_contents: (r: string) => [ficheros.has(r), new TextEncoder().encode(ficheros.get(r))],
    } },
    "ags/process": { execAsync: ejecutar },
    "../../estado/shell": { withPrivilegedPrompt: () => { throw new Error("el test no pide privilegios") } },
    "../../modulos/ajustes/disco/textos": {},
  })
  const { analizar, leerCache } = await import("../../ags/servicios/disco/analisis.ts")
  const { ejecutarLimpieza } = await import("../../ags/servicios/disco/limpieza.ts")
  const { ACCIONES, CATEGORIAS } = await import("../../ags/servicios/disco/catalogo.ts")
  const aviso = `recompila con almacenamiento/instalar.sh o revisa el formato. ${rompe("ags/servicios/disco/")}`

  const conocidas = (await ejecutar(["", "limpiar", "--listar"])).trim().split("\n")
  assert.deepEqual(conocidas.sort(), ACCIONES.map((a) => a.id).sort(), aviso)

  const analisis = await analizar()
  assert.ok(analisis.discos.length && analisis.discos.every((d) => d.total > 0), aviso)
  assert.ok(analisis.categorias.length >= 5, aviso)
  const catalogo = new Set<string>(CATEGORIAS.map((c) => c.id))
  assert.deepEqual(analisis.categorias.map((c) => c.id).filter((id) => !catalogo.has(id)), [], aviso)
  if (existsSync(join(casa, "bin/pacman"))) assert.ok(analisis.apps.length && analisis.apps[0].bytes > 0, aviso)
  assert.deepEqual(leerCache(), analisis, aviso)

  mkdirSync(join(casa, ".cache/thumbnails/normal"), { recursive: true })
  writeFileSync(join(casa, ".cache/thumbnails/normal/a.png"), "x".repeat(8192))
  const limpieza = await ejecutarLimpieza("miniaturas")
  assert.equal(limpieza.accion, "miniaturas", aviso)
  assert.notEqual(limpieza.estado, "error", `${limpieza.mensaje}. ${aviso}`)
  assert.ok(!existsSync(join(casa, ".cache/thumbnails/normal/a.png")), aviso)
})
