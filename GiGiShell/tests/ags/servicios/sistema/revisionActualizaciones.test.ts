// Revisión manual de actualizaciones: nada corre sin pulsar, no se cruzan dos, y tras actualizar
// en la terminal se vuelve a revisar.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular, sistema, turno } from "../energia/_falsos.ts"

const paneles: boolean[] = []
const terminales: string[][] = []
let terminal: () => Promise<void> = async () => {}
simular({
  "gi://GLib": { default: GLib },
  ags: { createState },
  "ags/process": { execAsync },
  "../../estado/shell": { setSettingsPanelVisible: (v: boolean) => paneles.push(v) },
  "../../utilidades/abrirTerminal": { abrirEnTerminal: (c: string, t: string) => { terminales.push([c, t]); return terminal() } },
  "../../utilidades/rutas": { RAIZ_REPO: "/repo" },
  "./revisionActualizacionesDatos": { interpretarRevision: (t: string) => ({ texto: t }) },
})
const m = await import("../../../../ags/servicios/sistema/revisionActualizaciones.ts")
beforeEach(() => {
  ejecutados.length = 0; paneles.length = 0; terminales.length = 0
  sistema.responder = () => "lista"; terminal = async () => {}
})

test("revisa con el script y no solapa dos revisiones", async () => {
  assert.equal(m.revision.get(), null)
  const p = m.buscarActualizaciones()
  m.buscarActualizaciones(); m.actualizar("sudo pacman -Syu")
  assert.equal(m.fase.get(), "buscando")
  await p
  assert.deepEqual(ejecutados, [["bash", "/falso/config/hypr/scripts/updates-monitor.sh", "--revisar"]])
  assert.deepEqual([m.fase.get(), m.fallo.get(), m.revision.get()], ["reposo", "", { texto: "lista" }])
  assert.deepEqual(terminales, [])
  assert.equal(m.INSTALADOR, "'/repo/install.sh'")
})

test("si la revisión falla no se enseña una lista vieja", async () => {
  await m.buscarActualizaciones()
  sistema.responder = () => { throw new Error("sin red") }
  await m.buscarActualizaciones()
  assert.deepEqual([m.fase.get(), m.fallo.get(), m.revision.get()], ["reposo", "revision", null])
})

test("actualizar cierra Ajustes, espera a la terminal y vuelve a revisar", async () => {
  let cerrar!: () => void
  terminal = () => new Promise<void>((r) => { cerrar = r })
  const p = m.actualizar("sudo pacman -Syu")
  assert.deepEqual([paneles, terminales, m.fase.get()], [[false], [["sudo pacman -Syu", "actualizaciones"]], "actualizando"])
  await turno()
  assert.equal(ejecutados.length, 0)
  cerrar(); await p
  assert.equal(ejecutados.length, 1)
  assert.equal(m.fallo.get(), "")
  await m.actualizar("")
  assert.equal(terminales.length, 1)
})

test("sin terminal se dice, y aun así se revisa", async () => {
  terminal = async () => { throw new Error("no hay terminal") }
  await m.actualizar("x")
  assert.deepEqual([m.fallo.get(), m.fase.get(), ejecutados.length], ["terminal", "reposo", 1])
})
