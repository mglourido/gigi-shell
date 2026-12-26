// El aviso tiene dos emisores (AGS y hypr/scripts/disk-monitor.sh) con umbrales y marca
// compartidos: aquí se prueba el de AGS y que el script entiende lo mismo.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { GLib, consolaAislada, ficheros, simular } from "../energia/_falsos.ts"
import { AVISO_LIBRE_BYTES, componerAviso, decidirAvisos, leerAvisados, serializarAvisados } from "../../../../ags/servicios/disco/vigilancia.ts"

const MARCA = "/falso/cache/gigishell/disco-avisos"
const avisos: string[][] = []
let sinNotifySend = false
simular({
  "gi://GLib": { default: { ...GLib, get_user_cache_dir: () => "/falso/cache", build_filenamev: (p: string[]) => p.join("/") } },
  "gi://Gio": { default: {
    SubprocessFlags: { NONE: 0 },
    Subprocess: { new: (argv: string[]) => { if (sinNotifySend) throw new Error("no está"); avisos.push(argv) } },
  } },
})
const { revisarDiscos } = await import("../../../../ags/servicios/disco/alerta.ts")

const GiB = 1024 ** 3
const disco = (punto: string, libre: number, total = 100 * GiB) =>
  ({ dispositivo: `/dev/falso${punto}`, punto, fs: "btrfs", total, usado: total - libre, libre, porcentaje: 0 })

test("avisa una vez, guarda la marca y no repite", () => {
  revisarDiscos([disco("/", GiB), disco("/datos libres", 50 * GiB), disco("/boot", 0, GiB)])
  assert.equal(avisos.length, 1)
  assert.equal(avisos[0][0], "notify-send")
  assert.match(avisos[0].at(-1)!, /1 GiB libres en \/\./)
  assert.deepEqual([...leerAvisados(ficheros.get(MARCA)!).keys()], ["/"])
  revisarDiscos([disco("/", GiB)])
  assert.equal(avisos.length, 1)
})

test("al liberarse el disco se borra la marca, y si no se pudo avisar no se pone", () => {
  revisarDiscos([disco("/", 50 * GiB)])
  assert.equal(leerAvisados(ficheros.get(MARCA)!).size, 0)
  sinNotifySend = true
  revisarDiscos([disco("/", GiB)])
  assert.equal(leerAvisados(ficheros.get(MARCA)!).size, 0)
})

test("varios discos llenos caben en un solo aviso, y las marcas sobreviven a puntos con espacios", () => {
  assert.equal(componerAviso([]), null)
  const dos = componerAviso([{ punto: "/", libre: GiB }, { punto: "/mis datos", libre: 2 * GiB }])!
  assert.equal(dos.titulo, "2 discos casi llenos")
  assert.deepEqual(dos.cuerpo.split("\n"), [
    "· Solo quedan 1 GiB libres en /. Libera espacio.", "· Solo quedan 2 GiB libres en /mis datos. Libera espacio.",
  ])
  const marcas = new Map([["/", 10], ["/mis datos", 20]])
  assert.deepEqual(leerAvisados(serializarAvisados(marcas) + "basura\nx\t/y\n"), marcas)
})

const c = consolaAislada(["tail", "mkdir"])
after(c.borrar)

test("disk-monitor.sh: mismo umbral, misma marca y misma espera", { skip: c.faltan.length > 0 }, () => {
  c.anotar("notify-send")
  c.falso("df", `printf '%s\\n' 'Source Mounted 1B-blocks Avail' \\
    '/dev/falso1 / ${100 * GiB} ${AVISO_LIBRE_BYTES - 1}' \\
    '/dev/falso1 /home ${100 * GiB} ${AVISO_LIBRE_BYTES - 1}' \\
    '/dev/falso2 /justo ${100 * GiB} ${AVISO_LIBRE_BYTES}' \\
    '/dev/falso3 /pequeno ${GiB} 0'`)
  const marca = () => readFileSync(join(c.casa, ".cache/gigishell/disco-avisos"), "utf8")
  const primera = c.ejecutar("hypr/scripts/disk-monitor.sh").ordenes
  assert.match(primera, /en \/\./)
  assert.doesNotMatch(primera, /justo|pequeno|\/home/)
  const avisados = leerAvisados(marca())
  assert.deepEqual([...avisados.keys()], ["/"])
  // AGS, con la marca que dejó el script, calla.
  assert.deepEqual(decidirAvisos([disco("/", GiB)], avisados, avisados.get("/")! + 60).avisar, [])
  assert.equal(c.ejecutar("hypr/scripts/disk-monitor.sh").ordenes, "")
})
