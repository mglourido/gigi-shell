// Orion (TypeScript) y el sorteo (Python) recorren las mismas carpetas con reglas copiadas: si
// discrepan, se ven fondos que nunca salen. Se comparan sobre un árbol temporal real.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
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
      FileQueryInfoFlags: { NOFOLLOW_SYMLINKS: 1 },
      File: {
        new_for_path: (dir: string) => ({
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
const { listWallpapers } = await import("../../../../ags/servicios/fondos/carpetasFondos.ts")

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
