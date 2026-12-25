// Cuándo se lanza el extractor, qué se recuerda y qué paleta acaba pintada. GTK, disco y
// `python3` son de mentira.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular, createState, GLib, ficheros, relojes, turno, vencer } from "../energia/_falsos.ts"

const [fondo, ponerFondo] = createState("")
const [activado, activar] = createState(true)
const [videos] = createState(true)
const [barra] = createState("negro")
const [config] = createState({ fondos: {} as Record<string, unknown> })
const [ajustes] = createState({ parametros: {}, manuales: [null, null, null] })
let pintado = ""
const lanzados: { ruta: string; dar: (s: string) => void; fallar: (m: string) => void }[] = []

simular({
  "gi://Gdk": { default: { Display: { get_default: () => ({}) } } },
  "gi://Gio": {
    default: {
      FileQueryInfoFlags: { NONE: 0 },
      File: { new_for_path: () => ({ query_info: () => ({ get_size: () => 10, get_modification_date_time: () => ({ to_unix: () => 1 }) }) }) },
    },
  },
  "gi://GLib": { default: { ...GLib, get_user_config_dir: () => "/falso/config", get_user_cache_dir: () => "/falso/cache" } },
  "ags": { createState },
  "ags/gtk4": {
    Gtk: {
      CssProvider: class { connect() {} load_from_string(s: string) { pintado = s } },
      StyleContext: { add_provider_for_display() {} },
      STYLE_PROVIDER_PRIORITY_USER: 800,
    },
  },
  "ags/process": {
    execAsync: (argv: string[]) => new Promise((dar, fallar) => lanzados.push({ ruta: argv[2], dar, fallar })),
  },
  "./acentoPreferencias": { ajustesAcento: ajustes },
  "../../modulos/ajustes/preferences": { acentoAdaptativoEnabled: activado, acentoVideos: videos, fondoShell: barra },
  "./formatosFondo": { esVideo: (r: string) => r.endsWith(".mp4") },
  "../apariencia/fondoShellVar": { rgbFondoShell: () => [8, 8, 12] },
  "../../modulos/orion/data/wallpaperConfig": {
    currentWallpaper: fondo, wallpapersConfig: config, firmaImagenDe: () => "", releerEstadoFondo: () => {},
  },
})
const { initAcentoAdaptativo } = await import("../../../../ags/servicios/fondos/acento.ts")

const salida = (color: string) => JSON.stringify({ acentos: [color, color, color] })
const esperar = async () => { for (let i = 0; i < 5; i++) await turno() }
const estado = () => JSON.parse(ficheros.get("/falso/cache/gigishell/acento-estado.json")!).estado
/** Pone un fondo y devuelve los procesos que ha lanzado. */
const poner = async (ruta: string) => {
  const antes = lanzados.length
  ponerFondo(ruta)
  await esperar()
  return lanzados.slice(antes)
}

initAcentoAdaptativo()

test("extrae una vez por fondo y luego acierta en caché sin proceso", async () => {
  const [a] = await poner("/f/a.png")
  a.dar(salida("#aa0000"))
  await esperar()
  assert.match(pintado, /--acento: #aa0000/)
  const [b] = await poner("/f/b.png")
  b.dar(salida("#00aa00"))
  await esperar()
  assert.deepEqual(await poner("/f/a.png"), [])
  assert.match(pintado, /--acento: #aa0000/)
  assert.equal(estado(), "cache")
})

test("un resultado que llega tarde no pisa al fondo nuevo", async () => {
  const [lento] = await poner("/f/lento.png")
  const [rapido] = await poner("/f/rapido.png")
  rapido.dar(salida("#0000aa"))
  await esperar()
  lento.dar(salida("#ffffff"))
  await esperar()
  assert.match(pintado, /--acento: #0000aa/)
})

test("«sin acento» vacía la hoja y también se recuerda", async () => {
  const [p] = await poner("/f/gris.png")
  p.fallar("sin-acento\n")
  await esperar()
  assert.equal(pintado, "")
  assert.equal(relojes.size, 0, "no debe reintentar")
  await poner("/f/a.png")
  assert.deepEqual(await poner("/f/gris.png"), [])
  assert.equal(pintado, "")
})

test("un fallo del entorno se reintenta dos veces y no se cachea", async () => {
  const antes = lanzados.length
  await poner("/f/roto.png")
  for (let i = 0; i < 3; i++) {
    lanzados.at(-1)!.fallar("ModuleNotFoundError: No module named 'PIL'")
    await esperar()
    vencer()
    await esperar()
  }
  assert.equal(lanzados.length - antes, 3)
  assert.equal(estado(), "fallo")
  await poner("/f/a.png")
  assert.equal((await poner("/f/roto.png")).length, 1)
})

test("apagarlo vacía la hoja sin lanzar nada", async () => {
  await poner("/f/a.png")
  const antes = lanzados.length
  activar(false)
  await esperar()
  assert.equal(pintado, "")
  assert.equal(lanzados.length, antes)
  assert.equal(estado(), "apagado")
})
