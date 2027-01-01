// La hibernación cruza tres piezas que se actualizan por separado: este módulo, el helper root
// (salida de `estado`, que sale de logind) e idle-action.sh (lee el JSON). Se prueban juntas, con
// `busctl`/`systemctl` falsos y sin los reales al alcance.
import { after, test } from "node:test"
import { existsSync } from "node:fs"
import assert from "node:assert/strict"
import { consolaAislada, createState, ejecutados, execAsync, ficheros, GLib, sistema, simular, turno } from "./_falsos.ts"

let lanzarSincrono = false
const abiertas: string[] = []
simular({
  "gi://GLib": { default: GLib },
  ags: { createState },
  "ags/process": {
    execAsync: (argv: string[]) => {
      if (lanzarSincrono) throw new Error("SpawnError: no existe el binario")
      return execAsync(argv)
    },
  },
  "../../utilidades/abrirTerminal": { abrirEnTerminal: (orden: string) => { abiertas.push(orden); return Promise.resolve("") } },
  "../../utilidades/rutas": { RAIZ_REPO: "/falso/repo" },
})
const h = await import("../../../../ags/servicios/energia/hibernacion.ts")

const ARCHIVO = "/falso/config/gigishell/hibernacion.json"
const consola = consolaAislada(["jq", "sed", "tail", "date"])
after(consola.borrar)
const sinJq = consola.faltan.includes("jq")

async function comprobarCon(respuestaLogind: string) {
  consola.falso("busctl", `printf '%s\\n' '${respuestaLogind}'`)
  const { salida } = consola.ejecutar("system/hibernacion/gigishell-hibernacion.sh", "estado")
  sistema.responder = () => salida
  h.comprobarHibernacion()
  await turno()
  return { ok: h.hibernacionActivable.get(), motivo: h.hibernacionMotivo.get() }
}

test("lo que contesta logind, pasado por el helper, decide si se puede activar", async () => {
  assert.deepEqual(await comprobarCon('s "yes"'), { ok: true, motivo: "" })
  assert.equal((await comprobarCon('s "challenge"')).ok, true)
  const na = await comprobarCon('s "na"')
  assert.equal(na.ok, false)
  assert.match(na.motivo, /swap/)
  assert.match((await comprobarCon('s "no"')).motivo, /política/)
  const rara = await comprobarCon("formato nuevo")
  assert.equal(rara.ok, false)
  assert.match(rara.motivo, /logind/)
})

test("sin helper instalado (execAsync lanza en síncrono) no revienta y lo explica", async () => {
  lanzarSincrono = true
  try {
    assert.doesNotThrow(() => h.comprobarHibernacion())
    await turno()
    assert.equal(h.hibernacionActivable.get(), false)
    assert.match(h.hibernacionMotivo.get(), /ayudante/)
  } finally {
    lanzarSincrono = false
  }
})

test("ajuste ausente, corrupto o con tipos raros → apagado y con un plazo válido", () => {
  const porDefecto = { enabled: false, totalSeconds: 3000 }
  ficheros.delete(ARCHIVO)
  assert.deepEqual(h.leerHibernacion(), porDefecto)
  for (const roto of ["", "{", "null", "[]", '{"enabled":"si","totalSeconds":"60"}', '{"totalSeconds":-5}']) {
    ficheros.set(ARCHIVO, roto)
    assert.deepEqual(h.leerHibernacion(), porDefecto, roto)
  }
})

/** Ejecuta `idle-action.sh suspend` con el estado dado y devuelve lo que pidió a systemctl. */
function alSuspender(json: string): string {
  consola.escribir("gigishell/hibernacion.json", json)
  consola.anotar("systemctl")
  return consola.ejecutar("hypr/scripts/idle-action.sh", "suspend").ordenes
}

test("el plan llega a systemd e idle-action.sh: con retardo suspende con alarma, si no a secas", { skip: sinJq }, () => {
  const casos = [
    { total: 3000, suspension: true, retardo: "1800", orden: "systemctl suspend-then-hibernate" },
    { total: 600, suspension: true, retardo: "0", orden: "systemctl suspend" },
    { total: 3000, suspension: false, retardo: "0", orden: "systemctl suspend" },
  ]
  for (const c of casos) {
    ejecutados.length = 0
    sistema.responder = () => ""
    const listener = h.aplicarHibernacion(
      { enabled: true, totalSeconds: c.total }, { timeout: 1200, enabled: c.suspension })
    assert.equal(listener.enabled, c.retardo === "0")
    // La regla sudoers solo admite esta forma exacta.
    assert.deepEqual(ejecutados, [["sudo", "-n", "/usr/local/bin/gigishell-hibernacion", "retardo", c.retardo]])
    assert.equal(alSuspender(ficheros.get(ARCHIVO)!), c.orden)
  }
})

test("con el JSON roto idle-action.sh suspende igualmente", { skip: sinJq }, () => {
  assert.equal(alSuspender("{"), "systemctl suspend")
})

test("preparar pasa al script la ruta de sudoers guardada, citada", async () => {
  const json = "/falso/config/gigishell/rutas-servicios.json"
  ficheros.set(json, '{"sudoers":"/etc/mi sudo"}')
  abiertas.length = 0
  h.prepararHibernacion()
  ficheros.delete(json)
  assert.deepEqual(abiertas, ["sudo bash '/falso/repo/system/hibernacion/gigishell-hibernacion-setup.sh' '/etc/mi sudo'"])
  await turno()
})

test("preparar y quitar abren una terminal con el script real y releen lo que dice logind", async () => {
  for (const [boton, script] of [[h.prepararHibernacion, "setup"], [h.quitarHibernacion, "quitar"]] as const) {
    abiertas.length = 0
    sistema.responder = () => "si"
    ejecutados.length = 0
    boton()
    await turno(); await turno()
    const relativa = `system/hibernacion/gigishell-hibernacion-${script}.sh`
    assert.deepEqual(abiertas, [`sudo bash '/falso/repo/${relativa}'`])
    assert.ok(existsSync(new URL(`../../../../${relativa}`, import.meta.url)), relativa)
    assert.ok(ejecutados.some((a) => a.at(-1) === "estado"), "al cerrar la terminal se vuelve a comprobar")
  }
})
