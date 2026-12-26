// La cola de recortes: cada uno pide gigas de RAM, así que nunca puede haber dos a la vez.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, createState, turno } from "../energia/_falsos.ts"

let ordenes: { argv: string[]; ok: () => void; fallo: (m: string) => void }[] = []
let hayPython = true
const avisos: string[][] = []
const [viendo, setViendo] = createState(false)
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
const { encolarFondos, cancelarFondo, cancelarCola, colaPerfil, trabajoPerfil, avisoPerfil, estadoPerfil,
  instalarPerfil, desinstalarPerfil, vaciarCachePerfil, olvidarFondo, usarPerfil } =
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

test("instalar, vaciar y desinstalar: su orden, una sola a la vez, y el estado releído", async () => {
  for (const [accion, orden] of [[instalarPerfil, "instalar"], [vaciarCachePerfil, "vaciar"],
    [desinstalarPerfil, "desinstalar"]] as const) {
    ordenes = []
    const hecho = accion()
    assert.deepEqual(trabajoPerfil.get(), { tipo: orden })
    void vaciarCachePerfil()
    encolarFondos(["/a"])
    assert.deepEqual(ordenes.map((o) => o.argv), [[orden]], "ni otra orden ni recortes mientras dura")
    assert.deepEqual(colaPerfil.get(), [])
    ordenes[0].ok()
    await hecho
    assert.equal(trabajoPerfil.get(), null)
    assert.deepEqual(estadoPerfil.get(), { fondos: [] })
  }
})

test("si instalar falla queda el aviso, y la orden siguiente lo borra", async () => {
  const falla = instalarPerfil()
  ordenes[0].fallo("sin red")
  await falla
  assert.equal(avisoPerfil.get(), "error")
  assert.equal(trabajoPerfil.get(), null)
  const bien = vaciarCachePerfil()
  assert.equal(avisoPerfil.get(), "")
  ordenes[1].ok()
  await bien
})

test("borrar la caché de un fondo y excluirlo: la orden exacta, aunque el script falle", async () => {
  const olvido = olvidarFondo("/con espacios.png")
  ordenes[0].fallo("no existe")
  await olvido
  for (const usar of [false, true]) {
    const hecho = usarPerfil("/a", usar)
    ordenes.at(-1)!.ok()
    await hecho
  }
  assert.deepEqual(ordenes.map((o) => o.argv), [["olvidar", "/con espacios.png"], ["usar", "/a", "no"], ["usar", "/a", "si"]])
})

test("cancelar la cola deja terminar el que está en curso, y no se borra su caché a medias", async () => {
  encolarFondos(["/a", "/b", "/c"])
  cancelarCola()
  await olvidarFondo("/b")
  assert.deepEqual(pedidas(), ["/a"])
  ordenes[0].ok()
  await esperar()
  assert.deepEqual(pedidas(), ["/a"])
  assert.equal(trabajoPerfil.get(), null)
})

test("el aviso de fin dice lo que pasó, y no sale si se está mirando la sección", async () => {
  const titulos: string[] = []
  for (const respuestas of [["ok", "ok"], ["ok", "rota"], ["perfil:sin-modelo"]]) {
    ordenes = []
    avisos.length = 0
    encolarFondos(["/x", "/y"].slice(0, respuestas.length))
    for (const [i, r] of respuestas.entries()) {
      r === "ok" ? ordenes[i].ok() : ordenes[i].fallo(r)
      await esperar()
    }
    assert.equal(avisos.length, 1)
    const [titulo, cuerpo] = avisos[0].slice(-2)
    assert.ok(avisos[0].includes("string:x-gigishell-event:fondos.cola-preparada"))
    assert.ok(cuerpo.length > 0 && !cuerpo.includes("{{"), cuerpo)
    titulos.push(titulo)
  }
  assert.equal(new Set(titulos).size, 3, `acabada, con fallos y detenida: ${titulos}`)

  setViendo(true)
  ordenes = []
  avisos.length = 0
  encolarFondos(["/z"])
  ordenes[0].ok()
  await esperar()
  assert.equal(avisos.length, 0)
})
