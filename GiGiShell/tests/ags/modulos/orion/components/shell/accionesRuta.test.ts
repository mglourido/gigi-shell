// Renombrar y mandar a la papelera desde Orion: siempre con diálogo, y el panel vuelve después.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular, turno } from "../../../../servicios/energia/_falsos.ts"

const pasos: unknown[] = []
let nombre: string | null = null, confirmar = false, suspende = true, falla = false
let dialogo: any
simular({
  "gi://GLib": { default: GLib },
  "../../state": {
    searchQuery: { get: () => "/d/a.txt" }, suspenderPanel: () => suspende,
    reanudarPanel: (o?: unknown) => pasos.push(["reanudar", o]),
  },
  "../../data/uninstall": { esperarOrionOculto: async () => pasos.push("oculto") },
  "../../data/rutas": {
    renombrarRuta: (r: string, n: string) => { if (falla) throw new Error("ya existe"); pasos.push(["renombrar", r, n]); return `/d/${n}` },
    moverAPapelera: async (r: string) => { if (falla) throw new Error("sin papelera"); pasos.push(["papelera", r]) },
    avisarError: (t: string, d: string) => pasos.push(["error", t, d]),
  },
  "../../data/rutas.modelo": {
    validarNombre: () => null, tramoSeleccionado: () => [0, 1], nombreDeRuta: (r: string) => r.split("/").pop(),
    consultaTrasCambio: (_q: string, _r: string, nueva: string | null) => nueva ?? "/d/",
  },
  "../../../confirmacion/PedirNombre": { pedirNombre: async (o: unknown) => ((dialogo = o), pasos.push("pedir"), nombre) },
  "../../../confirmacion/Confirmacion": { pedirConfirmacion: async (o: unknown) => ((dialogo = o), pasos.push("confirmar"), confirmar) },
})
console.error = () => {}
const m = await import("../../../../../../ags/modulos/orion/components/shell/accionesRuta.ts")
const esperar = async () => { for (let i = 0; i < 8; i++) await turno() }
beforeEach(() => { pasos.length = 0; nombre = null; confirmar = false; suspende = true; falla = false })

test("cancelar no toca nada y repone el panel como estaba", async () => {
  m.renombrarDesdeOrion("/d/a.txt", false); await esperar()
  assert.deepEqual(pasos, ["oculto", "pedir", ["reanudar", undefined]])
  assert.equal(dialogo.valor, "a.txt")
  pasos.length = 0
  m.borrarDesdeOrion("/d/a.txt"); await esperar()
  assert.deepEqual(pasos, ["oculto", "confirmar", ["reanudar", undefined]])
  assert.match(dialogo.detalle, /^\/d\/a\.txt\n/)
})

test("aceptar actúa y deja la consulta apuntando a lo nuevo", async () => {
  nombre = "b.txt"
  m.renombrarDesdeOrion("/d/a.txt", false); await esperar()
  assert.deepEqual(pasos.slice(2), [["renombrar", "/d/a.txt", "b.txt"], ["reanudar", { soltarApp: true, consulta: "/d/b.txt" }]])
  pasos.length = 0; confirmar = true
  m.borrarDesdeOrion("/d/a.txt"); await esperar()
  assert.deepEqual(pasos.slice(2), [["papelera", "/d/a.txt"], ["reanudar", { soltarApp: true, consulta: "/d/" }]])
})

test("un fallo se avisa; si Orion no estaba abierto no se reabre", async () => {
  falla = true; nombre = "b"; confirmar = true
  m.renombrarDesdeOrion("/d/a", true); await esperar()
  m.borrarDesdeOrion("/d/a"); await esperar()
  assert.deepEqual(pasos.filter((p: any) => p[0] === "error").map((p: any) => p[2]), ["ya existe", "sin papelera"])
  falla = false; suspende = false; pasos.length = 0
  m.borrarDesdeOrion("/d/a"); await esperar()
  assert.equal(pasos.some((p: any) => p[0] === "reanudar"), false)
})
