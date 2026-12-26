// Miniaturas de fondos: caché por contenido, como mucho 4 procesos a la vez y sin restos.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ficheros, GLib, simular, sistema } from "../../../servicios/energia/_falsos.ts"
import * as Gio from "../../../_procesos.ts"

const DIR = "/falso/cache/gigishell/wp-thumbs"
const borrados: string[] = []
const firmas = new Map<string, string>()
let tamano = 10
const podables = ["vieja.jpg"]
const ilegibles = new Set<string>()
simular({
  "gi://GLib": { default: {
    ...GLib, get_user_cache_dir: () => "/falso/cache", ChecksumType: { SHA256: 1 },
    compute_checksum_for_string: (_t: number, s: string) => s.replace(/\W/g, "_"),
    file_test: (r: string) => ficheros.has(r),
    idle_add: (_p: number, f: () => boolean) => { while (f()); return 1 },
  } },
  "gi://Gio": { default: {
    ...Gio, FileQueryInfoFlags: { NONE: 0 },
    File: { new_for_path: (ruta: string) => ({
      query_info: () => {
        if (ruta.includes("desaparecido")) throw new Error("no")
        return { get_modification_date_time: () => ({ to_unix: () => 5 }), get_size: () => tamano }
      },
      delete: () => borrados.push(ruta),
      enumerate_children: () => { let i = 0; return { next_file: () => (podables[i] ? { get_name: ((n) => () => n)(podables[i++]) } : null) } },
    }) },
  } },
  "gi://Gdk": { default: { Texture: { new_from_filename: (r: string) => { if (ilegibles.has(r)) throw new Error("x"); return `tex ${r}` } } } },
  "gi://GdkPixbuf": { default: {} },
  "../../../servicios/fondos/formatosFondo": { esVideo: (p: string) => p.endsWith(".mp4") },
  "../data/wallpaperConfig": { firmaImagenDe: (p: string) => firmas.get(p) ?? "" },
})
sistema.programas.add("magick")
const m = await import("../../../../../ags/modulos/orion/services/wallpaperThumbs.ts")
const clave = (p: string, extra = "") => `${DIR}/${`${p}|${tamano}|5|336x192${extra}`.replace(/\W/g, "_")}.jpg`
const vistas: [string, any][] = []
const pedir = (paths: string[], opciones?: object) => m.loadThumbnails(paths, (p, t) => vistas.push([p, t]), opciones)
beforeEach(() => { ficheros.clear(); vistas.length = 0; borrados.length = 0; ilegibles.clear(); firmas.clear(); Gio.procesos.vaciar() })

test("lo cacheado se muestra sin lanzar nada; lo que ya no sirve se poda", () => {
  ficheros.set(clave("/f/a.png"), "")
  pedir(["/f/a.png", "/f/desaparecido.png"])
  assert.deepEqual(vistas, [["/f/a.png", `tex ${clave("/f/a.png")}`]])
  assert.equal(Gio.procesos.hijos.length, 0)
  assert.deepEqual(borrados, [`${DIR}/vieja.jpg`])
  borrados.length = 0
  pedir(["/f/a.png"], { podar: false })
  assert.deepEqual(borrados, [])
})

test("lo que falta: magick con su orden exacta, 4 a la vez, sin restos si falla", () => {
  const paths = ["1", "2", "3", "4", "5", "6"].map((n) => `/f/${n}.png`)
  pedir(paths, { podar: false })
  assert.equal(Gio.procesos.hijos.length, 4)
  assert.deepEqual(Gio.procesos.argv()[0], ["magick", "/f/1.png[0]", "-thumbnail", "336x192", "-background", "black",
    "-alpha", "remove", "-alpha", "off", "-quality", "85", "-strip", clave("/f/1.png")])
  Gio.procesos.hijos[0].terminar()
  assert.deepEqual([vistas.map((v) => v[0]), Gio.procesos.hijos.length], [["/f/1.png"], 5])
  Gio.procesos.hijos[1].terminar({ ok: false })
  assert.deepEqual([vistas.length, borrados, Gio.procesos.hijos.length], [1, [clave("/f/2.png")], 6])
})

test("una miniatura ilegible se descarta y se rehace", () => {
  ficheros.set(clave("/f/a.png"), ""); ilegibles.add(clave("/f/a.png"))
  pedir(["/f/a.png"], { podar: false })
  assert.deepEqual(borrados, [clave("/f/a.png")])
  assert.equal(Gio.procesos.argv()[0].at(-1), clave("/f/a.png"))
})

test("vídeos y fondos con ajustes pasan antes por preparar-fondo.py", () => {
  firmas.set("/f/b.png", "brillo")
  pedir(["/f/v.mp4", "/f/b.png"], { podar: false })
  const py = "/falso/config/hypr/scripts/preparar-fondo.py"
  assert.deepEqual(Gio.procesos.argv(), [["python3", py, "/f/v.mp4"], ["python3", py, "/f/b.png"]])
  Gio.procesos.hijos[0].terminar({ stdout: '{"muestra":"/m/fotograma.png"}' })
  Gio.procesos.hijos[1].terminar({ stdout: "basura" })
  assert.equal(Gio.procesos.argv()[2][1], "/m/fotograma.png[0]")
  assert.equal(Gio.procesos.hijos.length, 3, "sin muestra no hay miniatura")
  Gio.procesos.hijos[2].terminar()
  assert.deepEqual(vistas.map((v) => v[0]), ["/f/v.mp4"])
})

test("la clave cambia con el tamaño y los ajustes; si magick no arranca, no se atasca", () => {
  firmas.set("/f/a.png", "x")
  ficheros.set(clave("/f/a.png", "|x"), "")
  pedir(["/f/a.png"], { podar: false })
  assert.equal(vistas.length, 1)
  let intentos = 0
  Gio.procesos.fallaAlLanzar = () => (intentos++, true)
  firmas.clear()
  pedir(["/f/1.png", "/f/2.png", "/f/3.png", "/f/4.png", "/f/5.png"], { podar: false })
  Gio.procesos.fallaAlLanzar = false
  assert.deepEqual([intentos, Gio.procesos.hijos.length], [5, 0], "un fallo libera su hueco y sigue con el resto")
})
