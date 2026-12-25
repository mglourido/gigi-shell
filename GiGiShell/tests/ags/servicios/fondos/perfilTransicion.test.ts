// La cola de recortes: cada uno pide gigas de RAM, así que nunca puede haber dos a la vez.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, createState, turno } from "../energia/_falsos.ts"

let ordenes: { argv: string[]; ok: () => void; fallo: (m: string) => void }[] = []
let hayPython = true
const avisos: string[][] = []
const [viendo] = createState(false)
const [seccion] = createState("wallpapers")

simular({
  "ags": { createState },
  "ags/process": {
    execAsync: (argv: string[]) => {
      if (argv[0] === "notify-send") { avisos.push(argv); return Promise.resolve("") }
      // `estado` contesta solo; las demás órdenes las resuelve el test.
      if (argv[2] === "estado") return Promise.resolve('{"fondos":[]}')
      return new Promise((dar, fallar) => ordenes.push({ argv: argv.slice(2), ok: () => dar(""), fallo: fallar }))
    },
  },
  "gi://GLib": { default: { find_program_in_path: () => (hayPython ? "/falso/python3" : null) } },
  "../../utilidades/rutas": { RAIZ_REPO: "/falso/repo" },
  "../../modulos/orion/data/wallpaperConfig": { listWallpapers: () => [] },
  "../../estado/shell": { seccionAjustes: seccion, settingsPanelVisible: viendo },
})
const { encolarFondos, cancelarFondo, colaPerfil, trabajoPerfil, avisoPerfil } =
  await import("../../../../ags/servicios/fondos/perfilTransicion.ts")

const esperar = async () => { for (let i = 0; i < 5; i++) await turno() }
const pedidas = () => ordenes.map((o) => o.argv[1])

beforeEach(() => {
  ordenes = []
  avisos.length = 0
  hayPython = true
})

test("de uno en uno, sin repetir, y se puede quitar lo que aún espera", async () => {
  encolarFondos(["/a", "/b", "/c"])
  encolarFondos(["/a", "/b"])
  assert.deepEqual(pedidas(), ["/a"])
  assert.deepEqual(colaPerfil.get(), ["/b", "/c"])
  cancelarFondo("/b")
  ordenes[0].ok()
  await esperar()
  assert.deepEqual(pedidas(), ["/a", "/c"])
  ordenes[1].ok()
  await esperar()
  assert.equal(trabajoPerfil.get(), null)
  assert.equal(avisos.length, 1)
})

test("un fallo suelto no para la cola; sin RAM o sin modelo se vacía", async () => {
  encolarFondos(["/a", "/b", "/c"])
  ordenes[0].fallo("imagen rota")
  await esperar()
  assert.deepEqual(pedidas(), ["/a", "/b"])
  ordenes[1].fallo("perfil:sin-ram")
  await esperar()
  assert.deepEqual(pedidas(), ["/a", "/b"])
  assert.deepEqual(colaPerfil.get(), [])
  assert.equal(avisoPerfil.get(), "sinRam")
  assert.equal(trabajoPerfil.get(), null)
})

test("sin python3 se informa del fallo y la cola no se queda atascada", async () => {
  hayPython = false
  encolarFondos(["/a"])
  await esperar()
  assert.equal(avisoPerfil.get(), "error")
  assert.equal(trabajoPerfil.get(), null)
})
