// El acento de punta a punta: `acento.ts` lanzando de verdad `acento-fondo.py` y `preparar-fondo.py`
// sobre imágenes y un vídeo recién generados, con la caché en un HOME temporal. Solo GTK es de
// mentira (se apunta el CSS que habría cargado).
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { simular, createState, GLib, relojes, turno, vencer } from "../energia/_falsos.ts"

const RAIZ = fileURLToPath(new URL("../../../..", import.meta.url))
const casa = mkdtempSync(join(tmpdir(), "acento-"))
process.on("exit", () => rmSync(casa, { recursive: true, force: true }))
mkdirSync(join(casa, ".config"))
symlinkSync(join(RAIZ, "ags"), join(casa, ".config/ags"))
symlinkSync(join(RAIZ, "hypr"), join(casa, ".config/hypr"))
const env = {
  PATH: process.env.PATH ?? "", HOME: casa, PYTHONDONTWRITEBYTECODE: "1",
  XDG_CACHE_HOME: join(casa, ".cache"), XDG_CONFIG_HOME: join(casa, ".config-vacio"),
}

const falta = (() => {
  try {
    execFileSync("python3", ["-c", "import PIL"], { stdio: "ignore" })
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" })
    return false as const
  } catch { return "faltan python3 con Pillow o ffmpeg" }
})()
const generar = (nombre: string, color: string, ...mas: string[]) => {
  const ruta = join(casa, nombre)
  if (!falta) execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=${color}:size=320x180:d=1`, ...mas, ruta])
  return ruta
}
const rojo = generar("rojo.png", "0xc02030", "-frames:v", "1")
const gris = generar("gris.png", "0x808080", "-frames:v", "1")
const verde = generar("verde.png", "0x20b050", "-frames:v", "1")
const video = generar("azul.mp4", "0x2050d0", "-pix_fmt", "yuv420p")

const [fondo, ponerFondo] = createState("")
const [activado] = createState(true)
const [videos, ponerVideos] = createState(true)
const [barra, ponerBarra] = createState("negro")
const [config, ponerConfig] = createState({ fondos: {} as Record<string, unknown> })
const [ajustes, ponerAjustes] = createState({ parametros: {}, manuales: [null, null, null] as (string | null)[] })
let css = ""
const lanzados: string[] = []

simular({
  "gi://Gdk": { default: { Display: { get_default: () => ({}) } } },
  "gi://Gio": {
    default: {
      FileQueryInfoFlags: { NONE: 0 },
      File: {
        new_for_path: (r: string) => ({
          query_info: () => {
            const s = statSync(r)
            return { get_size: () => s.size, get_modification_date_time: () => ({ to_unix: () => Math.floor(s.mtimeMs / 1000) }) }
          },
        }),
      },
    },
  },
  "gi://GLib": {
    default: {
      ...GLib,
      get_user_config_dir: () => join(casa, ".config"),
      get_user_cache_dir: () => join(casa, ".cache"),
      mkdir_with_parents: (r: string) => { mkdirSync(r, { recursive: true }); return 0 },
      file_get_contents: (r: string) => [true, new Uint8Array(readFileSync(r))],
      file_set_contents: (r: string, v: string) => { mkdirSync(dirname(r), { recursive: true }); writeFileSync(r, v); return true },
    },
  },
  "ags": { createState },
  "ags/gtk4": {
    Gtk: {
      CssProvider: class { connect() {} load_from_string(s: string) { css = s } },
      StyleContext: { add_provider_for_display() {} },
      STYLE_PROVIDER_PRIORITY_USER: 800,
    },
  },
  "ags/process": {
    execAsync: (argv: string[]) => new Promise((dar, fallar) => {
      // Si Ananicy le ha subido la prioridad a node, `prioridadNormal` antepone `nice -n N`.
      lanzados.push(argv.find((a) => a.endsWith(".py"))!.split("/").pop()!)
      execFile(argv[0], argv.slice(1), { env }, (e, out, err) => (e ? fallar(new Error(err.trim())) : dar(out)))
    }),
  },
  "./acentoPreferencias": { ajustesAcento: ajustes },
  "../../estado/preferencias.ts": { acentoAdaptativoEnabled: activado, acentoVideos: videos, fondoShell: barra },
  "./formatosFondo": { esVideo: (r: string) => r.endsWith(".mp4") },
  "../apariencia/fondoShellVar": { rgbFondoShell: (t: string) => (t === "negro" ? [8, 8, 12] : [32, 32, 32]) },
  "./wallpaperConfig.ts": {
    currentWallpaper: fondo, wallpapersConfig: config, firmaImagenDe: () => "", releerEstadoFondo: () => {},
  },
})
const { initAcentoAdaptativo, paletaCalculada, acentosExtraidos } =
  await import("../../../../ags/servicios/fondos/acento.ts")

const estado = () => {
  try { return JSON.parse(readFileSync(join(casa, ".cache/gigishell/acento-estado.json"), "utf8")) } catch { return {} }
}
/** Espera a que el último cálculo quede registrado para ese fondo. */
async function registrado(ruta: string, hasta = (_: any) => true) {
  const fin = Date.now() + 30_000
  while (!(estado().fondo === ruta && hasta(estado()))) {
    assert.ok(Date.now() < fin, `sin resultado para ${ruta}: ${JSON.stringify(estado())}`)
    await new Promise((r) => setTimeout(r, 20))
  }
  return estado()
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const domina = (hex: string, canal: number) => rgb(hex).every((v, i, todos) => i === canal || todos[canal] > v)

if (!falta) initAcentoAdaptativo()

test("de una imagen sale su color, se pinta y la segunda vez no lanza nada", { skip: falta }, async () => {
  ponerFondo(rojo)
  const e = await registrado(rojo)
  assert.equal(e.estado, "extraido", e.detalle)
  assert.ok(domina(e.acentos[0], 0), `un fondo rojo da ${e.acentos[0]}`)
  assert.ok(css.includes(e.acentos[0]) && css.includes("--acento"), css)
  assert.deepEqual([...acentosExtraidos.get()!], e.acentos)

  ponerFondo(gris)
  assert.equal((await registrado(gris)).estado, "sin-acento")
  assert.equal(css, "", "un fondo sin color devuelve los colores de fábrica")

  const antes = lanzados.length
  ponerFondo(rojo)
  assert.equal((await registrado(rojo)).estado, "cache")
  assert.equal(lanzados.length, antes)
  assert.ok(css.includes(e.acentos[0]))
})

test("de un vídeo se analiza un fotograma, y «en vídeos» apagado lo deja de fábrica", { skip: falta }, async () => {
  lanzados.length = 0
  ponerFondo(video)
  const e = await registrado(video)
  assert.deepEqual(lanzados, ["preparar-fondo.py", "acento-fondo.py"])
  assert.ok(domina(e.acentos[0], 2), `un vídeo azul da ${e.acentos?.[0]} (${e.detalle})`)
  ponerVideos(false)
  assert.equal((await registrado(video, (s) => s.estado === "apagado-video")).enfatizado, false)
  assert.equal(css, "")
  ponerVideos(true)
  await registrado(video, (s) => s.estado === "cache")
})

test("cambiar el tema de fondo recalcula contra la barra nueva", { skip: falta }, async () => {
  ponerFondo(rojo)
  await registrado(rojo)
  lanzados.length = 0
  ponerBarra("gris")
  await registrado(rojo, (s) => s.estado === "extraido")
  assert.deepEqual(lanzados, ["acento-fondo.py"])
})

test("la ficha del fondo manda: color propio y sin énfasis, sin volver a extraer", { skip: falta }, async () => {
  lanzados.length = 0
  ponerConfig({ fondos: { [rojo]: { acentos: ["#00ff00"] } } })
  await registrado(rojo, (s) => s.estado === "cache")
  assert.ok(css.includes("#00ff00"), css)
  ponerConfig({ fondos: { [rojo]: { sinEnfasis: true } } })
  await registrado(rojo, (s) => s.estado === "sin-enfasis")
  assert.equal(css, "")
  ponerConfig({ fondos: {} })
  await registrado(rojo, (s) => s.estado === "cache")
  assert.deepEqual(lanzados, [])
})

test("fijar un color en Ajustes espera a que se suelte el control", { skip: falta }, async () => {
  relojes.clear()
  const antes = css
  for (const c of ["#111111", "#abcdef"]) ponerAjustes({ parametros: {}, manuales: [c, null, null] })
  await turno()
  assert.equal(css, antes, "no en cada paso del deslizador")
  assert.equal(relojes.size, 1, "un solo recálculo pendiente")
  vencer()
  assert.ok(css.includes("#abcdef") && !css.includes("#111111"), css)
  ponerAjustes({ parametros: {}, manuales: [null, null, null] })
  vencer()
})

test("la ficha de otro fondo puede pedir su paleta sin cambiar lo pintado", { skip: falta }, async () => {
  const pintado = css
  const paleta = await paletaCalculada(verde)
  assert.equal(paleta?.length, 3)
  assert.ok(domina(paleta![0], 1), `un fondo verde da ${paleta![0]}`)
  assert.equal(css, pintado)
  lanzados.length = 0
  assert.deepEqual(await paletaCalculada(verde), paleta)
  assert.deepEqual(lanzados, [], "de la caché")
  assert.equal(await paletaCalculada(gris), null)
  assert.ok(existsSync(join(casa, ".cache/gigishell/acento-fondo.json")))
})
