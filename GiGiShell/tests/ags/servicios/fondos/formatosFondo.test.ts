// Qué es un fondo de vídeo y dónde se buscan: la lista es la de hypr/scripts/lib, compartida con
// wallpaper.sh. Aquí se carga el fichero REAL del repo.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { GLib, simular } from "../energia/_falsos.ts"

const real = readFileSync(fileURLToPath(new URL("../../../../hypr/scripts/lib/formatos-fondo.json", import.meta.url)))
let contenido: Uint8Array | null = real
let videos: string | null = "/casa/Vídeos"
simular({
  "gi://GLib": { default: {
    ...GLib, UserDirectory: { DIRECTORY_VIDEOS: 1 }, get_user_special_dir: () => videos,
    file_get_contents: (r: string) => {
      assert.equal(r, "/repo/hypr/scripts/lib/formatos-fondo.json")
      if (!contenido) throw new Error("no existe")
      return [true, contenido]
    },
  } },
  "../../utilidades/rutas": { RAIZ_REPO: "/repo" },
})
const cargar = (n: number) => import(`../../../../ags/servicios/fondos/formatosFondo.ts?${n}`)

test("con la lista del repo: vídeos por extensión sin mirar mayúsculas", async () => {
  const m = await cargar(1)
  assert.equal(m.esVideo("/x/LLUVIA.MP4"), true)
  assert.equal(m.esVideo("/x/lluvia.gif"), true)
  assert.equal(m.esVideo("/x/foto.png"), false)
  assert.ok(m.EXT_IMAGEN.includes(".jpg") && m.EXT_IMAGEN.includes(".webp"))
  assert.equal(m.DIR_FONDOS_VIDEO, "/casa/Vídeos/Fondos")
})

test("sin lista, las imágenes siguen y no hay vídeos", async () => {
  contenido = null; videos = null
  const m = await cargar(2)
  assert.deepEqual([...m.EXT_IMAGEN], [".jpg", ".jpeg", ".png", ".webp"])
  assert.equal(m.esVideo("/x/a.mp4"), false)
  assert.equal(m.DIR_FONDOS_VIDEO, "/falso/casa/Videos/Fondos")
})
