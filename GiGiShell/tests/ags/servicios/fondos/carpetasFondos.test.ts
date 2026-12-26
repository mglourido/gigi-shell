// Orion (TypeScript) y el sorteo (Python) recorren las mismas carpetas con reglas copiadas: si
// discrepan, se ven fondos que nunca salen. Se comparan sobre un árbol temporal real.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { simular } from "../energia/_falsos.ts"

const lib = fileURLToPath(new URL("../../../../hypr/scripts/lib", import.meta.url))
const formatos = JSON.parse(readFileSync(join(lib, "formatos-fondo.json"), "utf8"))

const casa = mkdtempSync(join(tmpdir(), "fondos-"))
process.on("exit", () => rmSync(casa, { recursive: true, force: true }))
const raiz = join(casa, "Wallpapers")
const videos = join(casa, "Videos")
for (const f of [
  "a.png", "B.JPG", "notas.txt", "sub/c.webp", "sub/honda/d.png", ".oculta/e.png",
  "proyecto/preview.gif", "proyecto/project.json", "carpeta.png/f.jpeg", "fuera/g.png",
]) {
  mkdirSync(join(raiz, f, ".."), { recursive: true })
  writeFileSync(join(raiz, f), "x")
}
mkdirSync(videos)
writeFileSync(join(videos, "v.mp4"), "x")
writeFileSync(join(videos, "v.png"), "x")
symlinkSync(join(raiz, "a.png"), join(raiz, "enlace.png"))
symlinkSync(join(raiz, "no-existe"), join(raiz, "colgado.png"))
symlinkSync(join(raiz, "fuera"), join(raiz, "enlace-carpeta"))

const TIPO = { REGULAR: 1, DIRECTORY: 2, SYMBOLIC_LINK: 3 }
/** Monitores vivos: carpeta → el aviso que dispararía inotify. */
const vigiladas = new Map<string, () => void>()
const tipo = (r: string) => {
  const s = lstatSync(r)
  return s.isSymbolicLink() ? TIPO.SYMBOLIC_LINK : s.isDirectory() ? TIPO.DIRECTORY : TIPO.REGULAR
}
simular({
  "gi://GLib": {
    default: {
      FileTest: { EXISTS: "existe", IS_REGULAR: "fichero" },
      file_test: (r: string, t: string) => {
        try { const s = statSync(r); return t === "existe" || s.isFile() } catch { return false }
      },
    },
  },
  "gi://Gio": {
    default: {
      FileType: TIPO,
      FileQueryInfoFlags: { NOFOLLOW_SYMLINKS: 1, NONE: 0 },
      FileMonitorFlags: { NONE: 0 },
      File: {
        new_for_path: (dir: string) => ({
          query_info: () => {
            const s = statSync(dir)
            const micros = Math.round(s.mtimeMs * 1000)
            return {
              get_size: () => s.size,
              get_attribute_uint64: () => Math.floor(micros / 1e6),
              get_attribute_uint32: () => micros % 1e6,
            }
          },
          monitor_directory: () => ({
            connect: (_: string, fn: () => void) => { vigiladas.set(dir, fn) },
            cancel: () => { vigiladas.delete(dir) },
          }),
          enumerate_children: () => {
            const nombres = readdirSync(dir)
            let i = 0
            return {
              next_file: () => {
                const n = nombres[i++]
                return n === undefined ? null : { get_name: () => n, get_file_type: () => tipo(join(dir, n)) }
              },
              close: () => {},
            }
          },
        }),
      },
    },
  },
  "../../utilidades/rutas": { RAIZ_REPO: casa },
  "./formatosFondo": { EXT_IMAGEN: formatos.imagen, EXT_VIDEO: formatos.video, DIR_FONDOS_VIDEO: videos },
})
const { listWallpapers, huellasDe, alCambiarFondos, sincronizarVigilancia } = await import("../../../../ags/servicios/fondos/carpetasFondos.ts")

test("Orion lista exactamente lo que ve el sorteo", () => {
  const sorteo: string[] = JSON.parse(execFileSync("python3", ["-B", "-c", [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    "import formatos_fondo as f",
    "print(json.dumps(sorted(f.listar(sys.argv[2], f.EXT_IMAGEN + f.EXT_VIDEO) | f.listar(sys.argv[3], f.EXT_VIDEO))))",
  ].join("\n"), lib, raiz, videos], { encoding: "utf8" }))
  const orion = listWallpapers()
  assert.deepEqual([...orion].sort(), sorteo)
  assert.deepEqual(orion.map((r) => r.slice(casa.length + 1)), [
    "Wallpapers/a.png", "Wallpapers/B.JPG", "Wallpapers/sub/c.webp", "Wallpapers/enlace.png",
    "Wallpapers/carpeta.png/f.jpeg", "Wallpapers/fuera/g.png", "Videos/v.mp4",
  ].sort((a, b) => a.startsWith("Videos") ? 1 : b.startsWith("Videos") ? -1
    : a.split("/").at(-1)!.toLowerCase().localeCompare(b.split("/").at(-1)!.toLowerCase())))
})

test("una carpeta ausente no rompe el listado", () => {
  rmSync(videos, { recursive: true })
  assert.ok(listWallpapers().length > 0)
})

test("la huella sigue a un fondo movido y cambia si se reescribe", () => {
  const [a, b] = [join(casa, "h.png"), join(casa, "movido.png")]
  writeFileSync(a, "uno")
  utimesSync(a, 1000, 1000)
  const antes = huellasDe([a, join(casa, "no-esta.png")])
  assert.deepEqual(Object.keys(antes), [a], "lo borrado entre listado y huella se salta")
  renameSync(a, b)
  assert.equal(huellasDe([b])[b], antes[a])
  utimesSync(b, 1000, 1000.5)
  assert.notEqual(huellasDe([b])[b], antes[a], "mismo tamaño y segundo: manda el microsegundo")
})

test("se vigilan las raíces y sus subcarpetas, las nuevas también, y las borradas se sueltan", () => {
  let avisos = 0
  const baja = alCambiarFondos(() => avisos++)
  sincronizarVigilancia()
  assert.ok(vigiladas.has(raiz) && vigiladas.has(videos) && vigiladas.has(join(raiz, "sub")))
  assert.ok(!vigiladas.has(join(raiz, ".oculta")) && !vigiladas.has(join(raiz, "proyecto")))

  const nueva = join(raiz, "nueva")
  mkdirSync(nueva)
  sincronizarVigilancia()
  vigiladas.get(nueva)!()
  assert.equal(avisos, 1)
  rmSync(nueva, { recursive: true })
  sincronizarVigilancia()
  assert.ok(!vigiladas.has(nueva))
  mkdirSync(nueva)
  sincronizarVigilancia()
  assert.ok(vigiladas.has(nueva), "una carpeta que vuelve con el mismo nombre se vigila de nuevo")
  rmSync(nueva, { recursive: true })

  baja()
  vigiladas.get(raiz)!()
  assert.equal(avisos, 1, "quien se da de baja no oye más")
})
