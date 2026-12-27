// Lo que `operaciones.ts` entiende de las respuestas de `hyprctl`: casi todos los fallos salen con
// código 0, así que solo el texto dice si se hizo.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

const registro: string[] = []
const hyprland = Object.fromEntries(["sync_workspaces", "sync_clients", "sync_monitors"].flatMap((m) => [
  [m, (fin: (o: unknown, r: unknown) => void) => { registro.push(m); fin(null, null) }],
  [`${m}_finish`, () => {}],
]))
simular({
  "ags/process": { execAsync },
  "./controlador": {
    obtenerHyprland: () => hyprland,
    iniciarOperacionEscritorios: () => registro.push("inicio"),
    terminarOperacionEscritorios: () => registro.push("fin"),
  },
})
const op = await import("../../../../ags/servicios/escritorios/operaciones.ts")
console.error = () => {}

const ESCRITORIOS = JSON.stringify([{ id: 1, monitorID: 0 }, { id: 2, monitorID: 0 }])
const CLIENTES = JSON.stringify([{ address: "0xa", workspace: { id: 1 } }, { address: "0xb", workspace: { id: 2 } }])

/** `cambios` son las respuestas a cada `change_id`, en orden. */
function compositor({ escritorios = ESCRITORIOS, cambios = [] as string[], lote = "ok\n\n\nok\n\n\nok" } = {}) {
  sistema.responder = (argv) => {
    if (argv[1] === "workspaces") return escritorios
    if (argv[1] === "clients") return CLIENTES
    if (argv[1] === "--batch") return lote
    return argv[2].includes("change_id") ? (cambios.shift() ?? "ok") : "ok"
  }
}
const ordenes = () => ejecutados.map((a) => a.slice(1).join(" "))
const lotes = () => ordenes().filter((o) => o.startsWith("--batch"))
const focos = () => ordenes().filter((o) => o.includes("hl.dsp.focus"))

beforeEach(() => { ejecutados.length = 0; registro.length = 0; compositor() })

test("un intercambio con «ok» solo renumera: ni mueve ventanas ni enfoca", async () => {
  await op.intercambiarEscritorios(1, 2, 1)
  assert.equal(ordenes().filter((o) => o.includes("change_id")).length, 3)
  assert.deepEqual([lotes(), focos()], [[], []])
  assert.deepEqual(registro, ["inicio", "sync_workspaces", "sync_clients", "sync_monitors", "fin"])
})

test("un «warning» de change_id (rc 0) es un rechazo: se mueven las ventanas y se enfoca", async () => {
  compositor({ cambios: ["warning: ID is taken"] })
  await op.intercambiarEscritorios(1, 2, 1)
  assert.equal(lotes().length, 1)
  assert.match(lotes()[0], /window\.move\(\{workspace='9999', window='address:0xa', follow=false\}\)/)
  assert.deepEqual(focos(), ["dispatch hl.dsp.focus({workspace=2})"])
})

test("rechazo a mitad: se deshace lo hecho antes de caer a mover", async () => {
  compositor({ cambios: ["ok", "warning: no such workspace", "ok"] })
  await op.intercambiarEscritorios(1, 2, 1)
  assert.match(ordenes()[3], /change_id\(\{workspace=9999, id=1\}\)/)
  assert.equal(lotes().length, 1)
})

test("si tampoco se puede deshacer, no se mueve nada sobre ids a medias", async () => {
  compositor({ cambios: ["ok", "warning", "warning"] })
  await op.intercambiarEscritorios(1, 2, 1)
  assert.deepEqual(lotes(), [])
  assert.ok(registro.includes("sync_clients"))
})

test("un lote con un error o respuestas de menos no enfoca el destino", async () => {
  for (const lote of ["ok\n\n\nerror: x\n\n\nok", "ok", "Couldn't connect"]) {
    ejecutados.length = 0
    compositor({ cambios: ["warning"], lote })
    await op.intercambiarEscritorios(1, 2, 1)
    assert.deepEqual(focos(), [], lote)
  }
  ejecutados.length = 0
  compositor({ cambios: ["warning"], lote: "warning: x\n\n\nok\n\n\nok\n" })
  await op.intercambiarEscritorios(1, 2, 1)
  assert.equal(focos().length, 1)
})

test("un JSON roto o que ya no es una lista no rechaza y libera la barra", async () => {
  for (const escritorios of ["", "unknown request", "{}"]) {
    ejecutados.length = 0; registro.length = 0
    compositor({ escritorios })
    await op.desplazarEscritorios(1, 2, [1, 2], 1)
    assert.equal(ejecutados.length, 1, escritorios)
    assert.deepEqual(registro, ["inicio", "fin"])
  }
})

test("dos operaciones seguidas no se entrelazan", async () => {
  await Promise.all([op.intercambiarEscritorios(1, 2, 1), op.intercambiarEscritorios(2, 1, 1)])
  assert.deepEqual(registro.filter((r) => r === "inicio" || r === "fin"), ["inicio", "fin", "inicio", "fin"])
})

test("un especial se abre por nombre; con un nombre inseguro o ausente no se manda nada", async () => {
  await op.enfocarEscritorio(3)
  await op.enfocarEscritorio(-98, "special:magia")
  await op.enfocarEscritorio(-98)
  await op.enfocarEscritorio(-97, "special:a') os.execute('x")
  assert.deepEqual(ordenes(), [
    "dispatch hl.dsp.focus({workspace=3})",
    "dispatch hl.dsp.workspace.toggle_special('magia')",
  ])
})

test("Ctrl se le pregunta al compositor; si no contesta, no está apretado", async () => {
  sistema.responder = () => "true\n"
  assert.equal(await op.controlPulsado(), true)
  assert.match(ordenes()[0], /^repl return hl\.is_key_down\('Control_L'\) or /)
  sistema.responder = () => "false\n"
  assert.equal(await op.controlPulsado(), false)
  sistema.responder = () => { throw new Error("sin hyprctl") }
  assert.equal(await op.controlPulsado(), false)
})
